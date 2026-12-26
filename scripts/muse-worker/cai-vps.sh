#!/usr/bin/env bash
# Cài muse2api và phần nối với web trên VPS Ubuntu/Debian. Chạy lại bao nhiêu lần cũng được.
#   sudo bash cai-vps.sh
# Không mở cổng nào ra internet: muse2api chỉ nghe ở 127.0.0.1, VPS tự hỏi việc từ web.
set -euo pipefail

MUSE_COMMIT=71ecaefb9702f4916bb5fc0ba40bf465c201897a
WRITER_URL=${WRITER_URL:-https://tool-seo-writer.onrender.com}
RAW=${RAW:-https://gitlab.com/nguyenlamptit1/tool-seo/-/raw/main/scripts/muse-worker}
DIR=/opt/muse-worker
SRC=/opt/muse2api-src

fail() { echo "LỖI: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail "Chạy bằng sudo."
command -v apt-get >/dev/null || fail "Chỉ hỗ trợ Ubuntu hoặc Debian."

free_mb=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)
echo "RAM còn trống: ${free_mb} MB"
[ "$free_mb" -ge 1500 ] || echo "CẢNH BÁO: nên còn trống khoảng 2000 MB, Chrome có thể bị tắt giữa chừng."

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq git curl python3 openssl >/dev/null
command -v docker >/dev/null || apt-get install -y -qq docker.io >/dev/null
systemctl enable --now docker >/dev/null 2>&1 || true

if ! docker ps --format '{{.Names}}' | grep -qx muse2api && ss -ltn | grep -q '127.0.0.1:18610 '; then
  fail "Cổng 18610 đang có chương trình khác dùng."
fi

id muse-worker >/dev/null 2>&1 || useradd --system --home-dir "$DIR" --shell /usr/sbin/nologin muse-worker
install -d -m 750 -o root -g muse-worker "$DIR"

# .env của muse2api: tạo một lần, giữ nguyên khóa khi chạy lại.
if [ ! -f "$DIR/.env" ]; then
  (umask 027; cat > "$DIR/.env" <<ENV
MUSE2API_HOST=0.0.0.0
MUSE2API_DRIVER=browser
MUSE2API_CHROMIUM_NO_SANDBOX=1
MUSE2API_ACCOUNT_MAX_CONCURRENCY=2
MUSE2API_WARM_THREADS=0
MUSE2API_API_KEY=m2a-$(openssl rand -hex 24)
MUSE2API_ADMIN_KEY=m2a-admin-$(openssl rand -hex 24)
ENV
  )
fi

if [ ! -f "$DIR/muse-worker.env" ]; then
  key=${MUSE_WORKER_KEY:-}
  [ -n "$key" ] || read -rp "Dán MUSE_WORKER_KEY (trong file muse-worker.env đã gửi): " key </dev/tty
  key=$(printf %s "$key" | tr -d '[:space:]')
  [ -n "$key" ] || fail "Thiếu MUSE_WORKER_KEY."
  (umask 027; printf 'WRITER_URL=%s\nMUSE_WORKER_KEY=%s\nMUSE2API_DIR=%s\n' "$WRITER_URL" "$key" "$DIR" > "$DIR/muse-worker.env")
fi

curl -fsSL "$RAW/muse_worker.py" -o "$DIR/muse_worker.py.moi"
mv "$DIR/muse_worker.py.moi" "$DIR/muse_worker.py"
chgrp muse-worker "$DIR"/.env "$DIR"/muse-worker.env "$DIR"/muse_worker.py
chmod 640 "$DIR"/.env "$DIR"/muse-worker.env "$DIR"/muse_worker.py

if ! docker image inspect "muse2api:$MUSE_COMMIT" >/dev/null 2>&1; then
  echo "Đang dựng muse2api, mất vài phút..."
  [ -d "$SRC/.git" ] || git clone -q https://github.com/www222fff/muse2api "$SRC"
  git -C "$SRC" cat-file -e "$MUSE_COMMIT" 2>/dev/null || git -C "$SRC" fetch -q origin
  git -C "$SRC" checkout -q "$MUSE_COMMIT"
  docker build -q -t "muse2api:$MUSE_COMMIT" "$SRC" >/dev/null
fi
docker rm -f muse2api >/dev/null 2>&1 || true
docker run -d --name muse2api --restart unless-stopped --env-file "$DIR/.env" \
  -p 127.0.0.1:18610:18610 --shm-size=1gb --memory=2g \
  -v muse2api-data:/app/data "muse2api:$MUSE_COMMIT" >/dev/null

cat > /etc/systemd/system/muse-worker.service <<UNIT
[Unit]
Description=Nối muse2api với web tool-seo
After=network-online.target docker.service
Wants=network-online.target

[Service]
User=muse-worker
Environment=TZ=Asia/Ho_Chi_Minh PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
ExecStart=/usr/bin/python3 $DIR/muse_worker.py
Restart=always
RestartSec=10
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable -q muse-worker
systemctl restart muse-worker

for _ in $(seq 30); do curl -fsS -m 3 http://127.0.0.1:18610/healthz >/dev/null 2>&1 && break; sleep 2; done
curl -fsS -m 3 http://127.0.0.1:18610/healthz >/dev/null || { docker logs --tail 30 muse2api; fail "muse2api chưa chạy được, gửi đoạn trên để xem."; }

cat <<DONE

XONG. muse2api và phần nối web đang chạy nền, tự bật lại khi VPS khởi động.
Còn một việc: nhập tài khoản muse.ai.
  1. Xem Admin Key:  sudo grep ADMIN_KEY $DIR/.env
  2. Trên máy cá nhân, giữ lệnh này mở:  ssh -N -L 18611:127.0.0.1:18610 <tai-khoan>@<ip-vps>
  3. Trong tiện ích muse2api, điền http://127.0.0.1:18611 và Admin Key ở trên, bấm Đọc và nhập.
Xem trạng thái:  sudo journalctl -u muse-worker -n 20
DONE
