# Báo cáo kỹ thuật: rule AI, prompt và MongoDB

Ngày 2026-12-07. Tài liệu này chỉ ra từng phần nằm ở đâu trong repo, chạy ra sao và mở phần nào khi cần trình bày. Đường dẫn tính từ thư mục gốc của dự án.

## 1. Rule AI

Mọi bước có AI đều đi qua một bộ rule. AI không được tin thẳng: kết quả của nó phải qua luật chạy bằng code, một vòng AI chấm lại, rồi tự sửa nếu sai. Rule không đạt thì kết quả bị gửi lại cho AI kèm lý do, tối đa hai lần sửa.

Bộ máy nằm ở `apps/api/src/core/rules`:

| Thư mục | Việc nó làm |
|---|---|
| `engine/` | chạy rule (`runner.ts`) và vòng tự sửa (`fix-loop.ts`, hàm `runWithFixes`) |
| `judge/` | AI chấm điểm các tiêu chí khó viết thành luật, kèm bộ mẫu chuẩn `golden/` để đo độ chính xác |
| `article/`, `outline/`, `edit/`, `export/` | luật cho bài viết, dàn ý, bản biên tập và HTML xuất ra |
| `config/` | cấu hình rule và danh sách từ cấm tiếng Việt (`phrases.vi.json`) |
| `management/` | bật tắt từng rule, đổi mức độ, ghi nhật ký (xem mục 3) |

Rule riêng của từng bước nghiên cứu nằm cạnh module của bước đó:

- Nghiên cứu từ khóa: `apps/api/src/modules/keyword-research/rules/`. Có `filter.rules.ts` (lọc từ), `cluster.rules.ts` (phân cụm), `group.rules.ts`, `expand.rules.ts` và `location.rules.ts` (gom địa điểm).
- Nghiên cứu đối thủ: `apps/api/src/modules/competitor-research/rules/`, gồm `classify.rules.ts`, `review.rules.ts`, `outline.rules.ts` và `preflight.rules.ts`.

Mỗi rule có mã riêng, ví dụ FI-01 đến FI-05 cho bước lọc và LO-01 đến LO-03 cho địa điểm. Rule chung cho mọi bước mang mã G, ví dụ G-12 quy định mọi dữ liệu đưa vào prompt phải bọc trong thẻ `<du_lieu>` để AI không coi chữ trong dữ liệu là lệnh.

Trên web, màn "Quản lý Rule" ở thanh bên cho bật tắt rule và xem lịch sử. Màn viết bài có panel chấm rule cho từng bài (`apps/web/src/app/writing/[id]/_components/rule-panel.tsx`).

Cách chạy thử khi trình bày:

- `POST /rules/check` chấm một đoạn văn bản bằng bộ rule.
- `npm run judge:eval -w @seo/api` đo độ chính xác của AI chấm so với bộ mẫu chuẩn.

Thiết kế đầy đủ: `docs/superpowers/specs/2026-12-03-ai-rules-design.md`.

## 2. Prompt cho AI

Không có prompt nào viết cứng trong code. Mỗi lượt gọi AI dùng một file `.md`, dòng đầu là system prompt, sau đó là dòng `---` rồi tới phần còn lại. Biến viết dạng `{{ten_bien}}` và được thay lúc gọi. Sửa nội dung file thì mã phiên bản prompt đổi theo, và mã đó được ghi vào bảng `ai_calls` nên luôn biết kết quả nào do bản prompt nào sinh ra. Quy ước ghi ở `apps/api/prompts/README.md`.

Có hai nơi chứa prompt.

Phía API (`apps/api/prompts/`), mỗi bước một file:

- `keyword-research/`: `kw-expand.md` (AI đề xuất từ), `kw-filter.md` (lọc), `kw-location.md` (gom địa điểm), `cl-group.md`, `cl-pair.md`, `cl-name.md` (phân cụm).
- `competitor-research/`: `classify-pages.md`, `insights.md`, `review-candidates.md`, `reference-outline.md` (dàn ý tham khảo) và `edit-outline-item.md`.
- `judge.md`: prompt cho AI chấm.

Phía viết bài (`apps/writer/prompts/`), dịch vụ Python chạy riêng với Claude Sonnet 5.5:

- Lập dàn ý: `task-outline.md`, `task-outline-fix.md`, `task-outline-edit.md`.
- Viết bài: `writer.md` (vai trò chung), `planner.md`, `task-section.md`, `task-section-fix.md`, `tones.md` (các giọng văn), `tool-call.md`.
- Phần phụ: `task-faq.md`, `task-title-ideas.md`, `task-meta-ideas.md`, `task-sapo-ideas.md`, `task-images.md`, `task-edit.md`, `retry.md`.

Thiết kế phần viết bài: `docs/superpowers/specs/2026-12-05-article-writer-design.md`. Giọng văn mẫu rút từ bài thật của Hupuna: `docs/phong-van-hupuna.md`.

## 3. MongoDB

Phía API dùng MongoDB Atlas, một cluster chung cho cả team, database tên `seo`. Chuỗi kết nối nằm trong `apps/api/.env` (`MONGODB_URI`, `MONGODB_DB`). Không đưa chuỗi này lên slide hay gửi vào nhóm chung. Máy nào muốn kết nối phải có IP trong mục Network Access của Atlas.

Hiện có các nhóm collection sau:

| Nhóm | Collection |
|---|---|
| Nghiên cứu từ khóa | `research_runs`, `keywords`, `clusters`, `serp_cache` |
| Dữ liệu công ty | `products`, `product_groups`, `site_posts`, `settings` |
| Nghiên cứu đối thủ | `competitor_runs`, `competitor_pages`, `competitor_page_sections`, `competitor_keyword_candidates`, `competitor_reference_outlines` và các collection `competitor_*` khác |
| Quản lý rule | `rule_overrides`, `rule_phrase_overrides`, `rule_audit_logs`, `rule_execution_logs` |
| Hệ thống | `ai_calls` (mỗi lượt gọi AI, kèm token), `counters` (cấp id số) |

Định nghĩa collection và index nằm trong mã nguồn, không có migration:

- `apps/api/src/modules/keyword-research/db/collections.ts`
- `apps/api/src/modules/competitor-research/db/collections.ts`
- `apps/api/src/core/rules/management/collections.ts`
- Cấp id số: `apps/api/src/core/db/counters.ts`, `ids.ts`. Index tự tạo lúc khởi động (`indexes.ts`).

Dịch vụ viết bài thì khác: nó có database riêng, là một file SQLite tại `apps/writer/data/writer.db`, không nằm trên Atlas. Dữ liệu bài viết nháp và lịch sử gọi AI của phần viết bài nằm ở đó.

Để cho sếp xem dữ liệu thật, mở Atlas trên web hoặc MongoDB Compass với database `seo`. Hướng dẫn cài đặt: `docs/setup.md` (mục MongoDB Atlas) và `docs/lam-viec-2-nguoi.md`. Thiết kế chuyển từ SQLite sang Mongo: `docs/superpowers/specs/2026-12-06-mongodb-migration-design.md`.
