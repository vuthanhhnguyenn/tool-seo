# Lưu ý nhánh `feature/competitor-research`

## Thay đổi chính
- Hoàn thiện module **Nghiên cứu đối thủ** (`apps/api/src/modules/competitor-research/`, `apps/web/src/app/competitors/`, `packages/shared/src/competitor.schema.ts`):
  - Tự động lấy SERP + crawl tối đa 20 trang, phân loại từng trang độc lập (tách loại trang và intent).
  - Trích xuất từ khóa ứng viên có nguồn + bổ sung từ khóa nhập tay (`+ Thêm từ khóa ngoài`).
  - Đánh giá độc lập bằng nhiều AI provider song song, tính đồng thuận + tổng hợp **Dàn ý tham khảo** (2–3 phương án kiểu trang, 3 Title SEO/phương án).
  - API handoff chỉ trả từ khóa đã duyệt: `GET /competitors/runs/:id/approved-keywords`.
- **Không sửa** `modules/keyword-research/`, SERP cache chung hay module Outline.

## Phần dùng chung có chỉnh sửa nhỏ (báo trước khi gộp `main`)
- `apps/api/src/core/config/env.ts` (+ `.env.example`): thêm biến tùy chọn `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD`, `GEMINI_API_KEY`, `GEMINI_MODEL_*` (mặc định rỗng, không ảnh hưởng `.env` cũ); đổi mặc định `GROQ_MODEL_LITE` sang `openai/gpt-oss-120b`.
- `apps/api/src/core/llm/*`: thêm provider `gemini` (`gemini-2.5-flash`) và retry cho `HTTP 502/503` tạm thời.
- `apps/web/src/lib/be-client.ts`: thêm timeout 30s và retry GET khi mất kết nối tạm thời.
- `.gitignore`: thêm `.env.local`.

## Khi pull về máy
- Khởi động API như bình thường — các migration `0000`–`0008` của `competitor-research` tự chạy vào SQLite.
- `GEMINI_API_KEY` và `DATAFORSEO_*` trong `apps/api/.env` là tùy chọn (để trống hệ thống tự bỏ qua).
- Đã kiểm tra xanh: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
