#!/usr/bin/env bash
# Cài hoặc cập nhật API của tool cùng Claude Code trên VPS Ubuntu/Debian. Chạy lại bao nhiêu lần cũng được.
#   bash scripts/vps/install.sh [ten-mien]
# Không có tên miền thì dùng <ip>.sslip.io để có HTTPS.
set -euo pipefail

APP_USER=toolseo
APP_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
ENV_FILE=$APP_DIR/apps/api/.env
NODE_DIR=/opt/tool-seo-node
SITES=/etc/caddy/sites
SITE=$SITES/tool-seo.caddy
UNIT=/etc/systemd/system/tool-seo-api.service
export DEBIAN_FRONTEND=noninteractive

say() { printf '\n==> %s\n' "$*"; }
fail() { printf '\nDỪNG: %s\n' "$*" >&2; exit 1; }
as_app() { runuser -u "$APP_USER" -- env HOME="/home/$APP_USER" PATH="$NODE_DIR/bin:/usr/bin:/bin" "$@"; }
env_value() { sed -n "s/^[[:space:]]*$1=//p" "$ENV_FILE" | tail -1 | sed "s/^[\"']//; s/[\"'][[:space:]]*\$//"; }

[ "$(id -u)" = 0 ] || fail "Chạy bằng root: sudo bash $0"
command -v apt-get >/dev/null || fail "Chỉ hỗ trợ Ubuntu hoặc Debian."
case $APP_DIR in /root/*) fail "Đặt code ở /opt/tool-seo, không đặt trong /root." ;; esac

say "Kiểm tra máy"
ram_mb=$(awk '/^MemTotal/ {print int($2 / 1024)}' /proc/meminfo)
echo "RAM: $ram_mb MB"
[ "$ram_mb" -ge 3500 ] || echo "CẢNH BÁO: Claude Code yêu cầu từ 4 GB RAM. Máy này có thể bị thiếu bộ nhớ."
for port in 80 443; do
  owner=$(ss -ltnpH "sport = :$port" | grep -o '"[^"]*"' | head -1 || true)
  [ -z "$owner" ] || [ "$owner" = '"caddy"' ] ||
    fail "Cổng $port đang được $owner dùng. File này cần Caddy giữ cổng 80 và 443, nên chưa thay đổi gì trên máy."
done

say "Cài gói hệ thống"
apt-get update -qq
apt-get install -y -qq git curl ca-certificates gnupg xz-utils >/dev/null
# Ubuntu 24.04 có sẵn Caddy, bản cũ hơn thì lấy từ kho của Caddy.
command -v caddy >/dev/null || apt-get install -y -qq caddy >/dev/null 2>&1 || true
if ! command -v caddy >/dev/null; then
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key |
    gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt -o /etc/apt/sources.list.d/caddy-stable.list
  chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy >/dev/null
fi

# Bản Node riêng cho tool, không đụng tới Node có sẵn của ứng dụng khác trên VPS.
if [ ! -x "$NODE_DIR/bin/node" ]; then
  say "Cài Node 24"
  case $(uname -m) in
    x86_64) arch=x64 ;;
    aarch64) arch=arm64 ;;
    *) fail "Không hỗ trợ loại CPU $(uname -m)." ;;
  esac
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  base=https://nodejs.org/dist/latest-v24.x
  curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/sums"
  file=$(awk -v end="linux-$arch.tar.xz" 'index($2, end) {print $2}' "$tmp/sums")
  curl -fsSL "$base/$file" -o "$tmp/$file"
  (cd "$tmp" && grep " $file\$" sums | sha256sum -c --quiet)
  mkdir -p "$NODE_DIR"
  tar -xJf "$tmp/$file" -C "$NODE_DIR" --strip-components=1
fi
export PATH=$NODE_DIR/bin:$PATH

say "Cài Claude Code"
npm install -g --silent --prefix "$NODE_DIR" @anthropic-ai/claude-code
[ -e /usr/local/bin/claude ] || ln -s "$NODE_DIR/bin/claude" /usr/local/bin/claude
"$NODE_DIR/bin/claude" --version

say "Cài và build API"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
cd "$APP_DIR"
as_app git pull --ff-only
as_app npm ci --include=dev --no-audit --no-fund
as_app npm run build:shared
as_app npm run build -w @seo/api

if [ ! -f "$ENV_FILE" ]; then
  install -o "$APP_USER" -g "$APP_USER" -m 600 "$APP_DIR/scripts/vps/env.example" "$ENV_FILE"
fi
chown "$APP_USER:$APP_USER" "$ENV_FILE"
chmod 600 "$ENV_FILE"

domain=${1:-}
[ -n "$domain" ] || domain=$(awk 'NR == 1 {print $1}' "$SITE" 2>/dev/null || true)
ip=$(curl -4fsS --max-time 15 https://api.ipify.org)
[ -n "$domain" ] || domain=${ip//./-}.sslip.io

say "Cấu hình tự khởi động và HTTPS"
cat >"$UNIT" <<UNIT_FILE
[Unit]
Description=tool-seo API
After=network-online.target
Wants=network-online.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR/apps/api
Environment=PORT=4000
Environment=PATH=$NODE_DIR/bin:/usr/bin:/bin
ExecStart=$NODE_DIR/bin/node dist/main
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT_FILE
mkdir -p "$SITES"
printf '%s {\n\treverse_proxy 127.0.0.1:4000\n}\n' "$domain" >"$SITE"
grep -qF "import $SITES/*.caddy" /etc/caddy/Caddyfile || printf '\nimport %s/*.caddy\n' "$SITES" >>/etc/caddy/Caddyfile
systemctl daemon-reload
if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
fi

missing=
for name in API_KEY MONGODB_URI CLAUDE_CLI_PASSWORD CLAUDE_CODE_OAUTH_TOKEN; do
  [ -n "$(env_value "$name")" ] || missing="$missing $name"
done
if [ -n "$missing" ]; then
  say "Đã cài xong phần mềm. Còn thiếu:$missing"
  echo "1. Tạo token:       claude setup-token"
  echo "2. Điền cấu hình:   nano $ENV_FILE"
  echo "3. Trong MongoDB Atlas, mục Network Access, thêm IP: $ip"
  echo "4. Chạy lại:        bash $APP_DIR/scripts/vps/install.sh"
  exit 0
fi
# Địa chỉ nội bộ của Render không gọi được từ ngoài Render.
case $(env_value WRITER_URL) in https://*) ;; *) echo "CẢNH BÁO: WRITER_URL phải là địa chỉ https:// của Writer." ;; esac
case $(env_value REDIS_URL) in *@red-* | *//red-*) echo "CẢNH BÁO: REDIS_URL là địa chỉ nội bộ của Render, viết bài theo lô sẽ không chạy trên VPS." ;; esac

say "Khởi động"
systemctl enable --quiet tool-seo-api
systemctl restart tool-seo-api
systemctl reload-or-restart caddy
ok=
for _ in $(seq 30); do
  # Không gửi khóa thì API trả 401: nghĩa là đang chạy và đang khóa.
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 http://127.0.0.1:4000/health || true)" = 401 ] && ok=1 && break
  sleep 2
done
if [ -z "$ok" ]; then
  journalctl -u tool-seo-api -n 30 --no-pager || true
  fail "API chưa chạy được. Xem lỗi ở trên. Hay gặp nhất là Atlas chưa cho phép IP $ip."
fi
for _ in $(seq 20); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "https://$domain/health" || true)" = 401 ] &&
    say "XONG. API đang chạy ở https://$domain" && exit 0
  sleep 3
done
fail "API đã chạy trong máy nhưng https://$domain chưa mở được. Kiểm tra tên miền đã trỏ về $ip và nhà cung cấp VPS đã mở cổng 80, 443."
