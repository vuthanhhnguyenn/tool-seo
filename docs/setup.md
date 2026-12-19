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
- Chép `apps/writer/.env.example` thành `apps/writer/.env`, đặt cùng `API_KEY` và điền cấu hình nhà cung cấp AI cho Writer. Nếu dùng 9Router như cấu hình hiện tại, mở 9Router trên máy trước khi chạy.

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
npm run local
```

Lệnh khởi động Redis, API, Web và Writer. Mở http://localhost:3000. Nếu cần chạy riêng Writer, dùng `npm run writer`. Lệnh dùng môi trường `apps/writer/.venv` nếu đã có (tự chạy `uv sync` để cài gói mới sau khi pull), hoặc dùng uv để thiết lập và chạy.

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

Mỗi lần demo, mở Docker Desktop và chạy từ thư mục gốc:

```bash
npm run vercel
```

Lệnh khởi động Redis, Nest và Writer trên máy. Sau khi Nest phản hồi ở cổng 4000, lệnh mở Cloudflare Tunnel, cập nhật `BE_URL` và deploy frontend lên Vercel Production.

Máy tắt hoặc đóng cửa sổ tunnel thì web trên Vercel không gọi được BE.

## 4. Khi có tên miền riêng

Chuyển sang named tunnel, tạo Cloudflare Access application cho hostname kèm service token,
rồi điền `CF_ACCESS_CLIENT_ID` và `CF_ACCESS_CLIENT_SECRET` trên Vercel. Khi đó `BE_URL` cố định.

## Viết theo lô

- **Mock.** Bật `WRITING_BATCH_MOCK_ENABLED=true` trong `apps/api/.env`, chạy Redis và khởi động lại API. Mở **Viết theo lô** ở thanh bên để tạo lượt hoặc xem lô trước đó. Mock không gọi model và không xuất WordPress.
- **Live.** Đặt `WRITING_BATCH_LIVE_ENABLED=true` trong cả `apps/api/.env` và `apps/writer/.env`. Đặt `WRITING_BATCH_PROVIDER_ID` ở Writer và `WRITING_BATCH_PRICING_JSON` ở API. Provider và model trong bảng giá phải khớp `liveProvider` và `liveModel` của `GET /internal/writing/jobs/health`. Bảng giá mẫu dưới đây mô tả cấu trúc. Thay chuỗi hướng dẫn bằng giá và giới hạn dạng số đã xác nhận trước khi dùng.
- Chạy `npm run batch:doctor -w @seo/api` để kiểm tra Redis, Writer, các cờ và bảng giá. Lệnh thoát với mã 1 nếu Live chưa sẵn sàng. Có thể chạy Live khi mock tắt.
- `WRITING_BATCH_MAX_TOPICS` mặc định 10 và nhận số nguyên từ 1 đến 20. Mỗi chủ đề có tối đa hai giọng. Worker dùng tối đa hai slot gọi AI. Hệ thống từ chối lô vượt giới hạn chủ đề hoặc vượt dự toán đã xác nhận. Nếu không rõ phí thực trả, lô dừng để đối soát.

```json
{
  "provider": "<liveProvider của Writer>",
  "model": "<liveModel của Writer>",
  "currency": "USD",
  "effectiveDate": "YYYY-MM-DD",
  "inputTokenLimit": "<giới hạn đầu vào đã xác nhận>",
  "outputTokenLimit": "<giới hạn đầu ra đã xác nhận>",
  "maxBatchCost": "<trần USD đã xác nhận>",
  "usdPerMillion": {
    "input": "<giá đầu vào từ nhà cung cấp>",
    "output": "<giá đầu ra từ nhà cung cấp>",
    "cacheRead": "<giá đọc cache từ nhà cung cấp>",
    "cacheWrite": "<giá ghi cache từ nhà cung cấp>"
  }
}
```
