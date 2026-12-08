# Cài đặt và chạy

## 1. Chạy trên máy

Cần: Node 24, Docker Desktop, [uv](https://docs.astral.sh/uv/) (cho dịch vụ viết bài).

```bash
npm install
```

Tạo file env:

- Chép `apps/api/.env.example` thành `apps/api/.env`, điền `API_KEY`. Sinh key:
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
- Chép `apps/web/.env.example` thành `apps/web/.env.local`, điền `BE_API_KEY` bằng đúng `API_KEY` ở trên.

### MongoDB Atlas

Backend dùng một cluster MongoDB Atlas dùng chung cho cả team. Không cài Mongo trên máy và không chạy Mongo trong Docker; Atlas đã là replica set nên transaction dùng được. Test tự động chạy trên Mongo trong bộ nhớ, không cần Atlas.

Một người tạo cluster (bản M0 miễn phí là đủ):

1. Tạo tài khoản trên https://www.mongodb.com/cloud/atlas và một cluster M0.
2. Trong **Database Access**, tạo database user riêng cho từng người.
3. Trong **Network Access**, thêm IP của các máy chạy backend (hoặc IP mạng công ty).
4. Bấm **Connect**, lấy chuỗi kết nối dạng `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/seo?retryWrites=true&w=majority`.
5. Gửi chuỗi kết nối cho từng người qua kênh riêng, không commit và không gửi vào chat công khai.

Mỗi người điền vào `apps/api/.env`:

```
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/seo?retryWrites=true&w=majority
MONGODB_DB=seo
```

Thiếu `MONGODB_URI` thì backend báo lỗi rõ ràng ngay lúc khởi động. Vì cả team dùng chung một database, ai chạy thử trên máy mình cũng ghi vào dữ liệu thật.

Chép dữ liệu cũ từ SQLite (chỉ chạy một lần, bởi người quản lý cluster):

1. Sao lưu `apps/api/data/app.db*` vào `backups/sqlite-2026-12-06/` (thư mục này bị git bỏ qua, không xóa vội).
2. Chạy `npm run db:import-sqlite -w @seo/api -- data/app.db`. Script đọc SQLite ở chế độ chỉ đọc, giữ nguyên `_id`, parse cột JSON và đổi `0/1` thành boolean.
3. Đọc bảng so sánh ở cuối: cả 22 bảng phải khớp số dòng với số tài liệu. Chạy lại không tạo bản trùng; nếu collection đích đã có dữ liệu thì script dừng, chỉ thêm `--force` khi thật sự cần.
4. Khi đã yên tâm, chuyển các file `app.db*` vào thư mục sao lưu; `apps/api/data/` không còn được tạo ra.

Chạy:

```bash
docker compose up -d
npm run dev
```

Mở http://localhost:3000.

Phần Viết bài cần thêm dịch vụ Python:

- Chép `apps/writer/.env.example` thành `apps/writer/.env`, điền `API_KEY` giống `apps/api/.env` và `OPENCODE_API_KEY` (key OpenCode Go).
- Ở cửa sổ khác: `npm run writer` (nghe ở `127.0.0.1:4100`, web gọi qua Nest).

Chưa chạy thì trang Viết bài báo "Dịch vụ viết bài chưa chạy".

## 2. Bật đăng nhập (đang tắt)

Trong `apps/web/.env.local` (hoặc env trên Vercel):

```
AUTH_ENABLED=true
AUTH_SECRET=<chuỗi ngẫu nhiên từ 32 ký tự>
AUTH_USERS=email1:salt:hash,email2:salt:hash
```

Khi API bật xác thực, đặt cùng `AUTH_ENABLED=true` và `AUTH_SECRET` trong `apps/api/.env`; proxy web gửi JWT Bearer ngắn hạn kèm API key.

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
2. Chạy BE: `npm run dev` (hoặc `npm run build` rồi `npm run start:prod -w @seo/api`). Cần viết bài thì chạy thêm `npm run writer`.
3. Ở cửa sổ khác: `npm run tunnel`. Script lấy URL tunnel mới, cập nhật `BE_URL` trên Vercel và deploy lại.

Máy tắt hoặc đóng cửa sổ tunnel thì web trên Vercel không gọi được BE.

## 4. Khi có tên miền riêng

Chuyển sang named tunnel, tạo Cloudflare Access application cho hostname kèm service token,
rồi điền `CF_ACCESS_CLIENT_ID` và `CF_ACCESS_CLIENT_SECRET` trên Vercel. Khi đó `BE_URL` cố định.
