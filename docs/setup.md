# Cài đặt và chạy

## 1. Chạy trên máy

Cần: Node 24, Docker Desktop.

```bash
npm install
```

Tạo file env:

- Chép `apps/api/.env.example` thành `apps/api/.env`, điền `API_KEY`. Sinh key:
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
- Chép `apps/web/.env.example` thành `apps/web/.env.local`, điền `BE_API_KEY` bằng đúng `API_KEY` ở trên.

Chạy:

```bash
docker compose up -d
npm run dev
```

Mở http://localhost:3000.

## 2. Bật đăng nhập (đang tắt)

Trong `apps/web/.env.local` (hoặc env trên Vercel):

```
AUTH_ENABLED=true
AUTH_SECRET=<chuỗi ngẫu nhiên từ 32 ký tự>
AUTH_USERS=email1:salt:hash,email2:salt:hash
```

Tạo `salt:hash` cho một mật khẩu: `npm run hash-password -w @seo/web -- "mat-khau"`

## 3. Deploy lên Vercel và mở tunnel

**Cảnh báo:** khi đăng nhập đang tắt, ai biết địa chỉ Vercel cũng dùng được tool và gọi được xuống máy bạn.
Trước khi deploy, hãy bật đăng nhập (mục 2) hoặc bật Deployment Protection trong Vercel.

Làm một lần:

```bash
winget install --id Cloudflare.cloudflared
npm i -g vercel
vercel login
vercel link
```

Chạy `vercel link` ở thư mục gốc repo. Sau đó vào Vercel dashboard, mục Settings, đặt **Root Directory** là `apps/web`.

Thêm env cho Production (ba biến `AUTH_*` chỉ cần khi bật đăng nhập):

```bash
vercel env add BE_API_KEY production
vercel env add AUTH_ENABLED production
vercel env add AUTH_SECRET production
vercel env add AUTH_USERS production
```

Mỗi lần demo:

1. Mở Docker Desktop, chạy `docker compose up -d`.
2. Chạy BE: `npm run dev` (hoặc `npm run build` rồi `npm run start:prod -w @seo/api`).
3. Ở cửa sổ khác: `npm run tunnel`. Script lấy URL tunnel mới, cập nhật `BE_URL` trên Vercel và deploy lại.

Máy tắt hoặc đóng cửa sổ tunnel thì web trên Vercel không gọi được BE.

## 4. Khi có tên miền riêng

Chuyển sang named tunnel, tạo Cloudflare Access application cho hostname kèm service token,
rồi điền `CF_ACCESS_CLIENT_ID` và `CF_ACCESS_CLIENT_SECRET` trên Vercel. Khi đó `BE_URL` cố định.
