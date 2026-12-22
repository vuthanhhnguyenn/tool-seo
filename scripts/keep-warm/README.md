# Worker keep-warm (tool-seo)

Cloudflare Worker `hupuna-seo-keep-warm` ping web, API và Writer theo lịch để vào test không phải chờ máy chủ khởi động lại. Worker này tách riêng với `chichbong-keep-warm` của dự án chichbong.

| Dịch vụ | Nơi chạy | Đường dẫn ping |
|---|---|---|
| Web Next.js → API | Vercel | `https://tool-seo-web.vercel.app/api/be/health` |
| API Nest | Render | `https://tool-seo-api.onrender.com/health` |
| Writer Python (FastAPI) | Render | `https://tool-seo-writer.onrender.com/writing/health` |

Lịch: 5 phút/lần, 8:00–18:59 giờ Việt Nam, thứ 2 đến thứ 7 (cron `*/5 1-11 * * mon-sat`, giờ UTC).

Files:
- `worker.js`: code worker, có chú thích.
- `wrangler.toml`: tên worker, tài khoản Cloudflare, cron.

## Cách 1: dán trên dashboard Cloudflare (không cần cài gì)

1. Mở https://dash.cloudflare.com/63132729f62f130c603a7354d7be7aee/workers-and-pages
2. Bấm **Create application** → **Start with Hello World!** (hoặc **Create Worker**).
3. Đặt tên `hupuna-seo-keep-warm` → **Deploy**.
4. Bấm **Edit code**, xoá hết code mẫu, dán toàn bộ `worker.js` → **Deploy**.
5. Quay lại trang worker → **Settings** → **Trigger Events** (hoặc **Triggers**) → **Add** → **Cron Triggers**.
   Chọn kiểu nhập cron, gõ `*/5 1-11 * * mon-sat` → **Add** / **Save**.
6. (Tuỳ chọn) **Settings** → **Variables and Secrets** → **Add** → loại **Secret**, tên `API_KEY`, giá trị là `API_KEY` của tool-seo → **Deploy**.
7. Mở `https://hupuna-seo-keep-warm.nducduydev.workers.dev`. Thấy 3 dòng `"awake": true` là xong.
   Không có `API_KEY` thì API và Writer hiện `"status": 401`, vẫn là đã thức.

Xem lịch sử ping: trang worker → **Observability** / **Logs**.

## Cách 2: deploy bằng Wrangler từ máy

Cần Node 18 trở lên. Chạy từ gốc repo:

```bash
cd scripts/keep-warm
npx wrangler login              # mở trình duyệt, đăng nhập Cloudflare
npx wrangler deploy             # đẩy worker.js và cron trong wrangler.toml
npx wrangler secret put API_KEY # (tuỳ chọn) dán API_KEY của tool-seo
```

Chạy thử trên máy trước khi deploy:

```bash
npx wrangler dev --test-scheduled
# Mở tab terminal khác:
curl http://localhost:8787/                                           # ping thử, xem kết quả
curl "http://localhost:8787/__scheduled?cron=*%2F5+1-11+*+*+mon-sat"     # giả lập lượt chạy theo lịch
```

Xem log trực tiếp sau khi deploy: `npx wrangler tail`.

## Thêm hoặc bớt dịch vụ

Sửa mảng `TARGETS` trong `worker.js`, mỗi dòng một đường dẫn, rồi deploy lại:

```js
{ name: "ten-dich-vu", url: "https://ten-dich-vu.onrender.com/health" },
```

## Lưu ý về Render gói free

Render free có 750 giờ chạy mỗi tháng cho cả tài khoản (https://render.com/docs/free). Giữ API và Writer thức 24/7 tốn khoảng 1.490 giờ, hết hạn mức khoảng giữa tháng và Render tạm dừng service tới đầu tháng sau. Vì vậy worker chỉ ping 8:00–19:00, thứ 2 đến thứ 7 (khoảng 610 giờ).

- Lên gói Starter: đổi cron thành `*/5 * * * *`.
- Đổi giờ: cron dùng giờ UTC. Ví dụ 7:00–21:59 giờ VN mỗi ngày là `*/5 0-14 * * *`.
