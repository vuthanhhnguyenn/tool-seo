# Kiểu bài "Sản phẩm chưa có dữ liệu" (AI tự tìm tài liệu trên web)

Ngày: 2026-12-12. Phạm vi: `apps/writer`, `packages/shared`, `apps/web`. Không đổi `apps/api` ngoài việc map kiểu trang khi gọi bộ rule (xem dưới).

## Ý định

Marketing cần viết về sản phẩm mà Hupuna chưa có dữ liệu (không có trong catalog, không có file tay). Chọn kiểu bài mới ở ô "Kiểu bài". AI tự tìm tài liệu trên web bằng công cụ tìm web của model, rồi viết bài chỉ từ kiến thức chung và tài liệu đó. Bài không dùng dữ liệu công ty.

Anti-goal: bài nói điều riêng về Hupuna (giá, cam kết, "chúng tôi", mời mua, kênh liên hệ); số liệu không có nguồn; giao diện treo mà không báo gì.
Non-goal: dùng SERP API (Geekflare) hay đọc trang đối thủ; tự động đăng bài.

## Đã kiểm chứng

`POST {OPENCODE_BASE_URL}/v1/responses` với `{"model": <MODEL_PLANNING>, "input": "...", "max_output_tokens": N, "tools": [{"type": "web_search"}]}` và header `Authorization: Bearer <OPENCODE_API_KEY>` trả kết quả web thật, có ngày hiện tại và link nguồn (đã thử). Phần `output` có item `message` chứa `output_text` kèm `annotations` URL. Đường `/v1/messages` (Anthropic) không tìm web thật, không dùng.

## Thiết kế

### Dữ liệu
- `PageType` ở `packages/shared` và `apps/writer/writer/models.py` thêm giá trị `"research"`. Nhãn UI: "Sản phẩm chưa có dữ liệu (AI tự tìm tài liệu)".
- Cột mới `research_json TEXT` trong bảng `articles` (`writer/store.py`, thêm bằng migration giống cách các cột khác đã được thêm). Lưu `{"summary": str, "facts": [{"text", "sourceUrl"}], "sources": [{"title", "url"}], "searchedAt": iso}`.
- Gọi `apps/api` `/rules/check` và `/rules/check-outline`: `pageType` `"research"` gửi thành `"blog"` (enum của API chỉ có blog/product). Thực hiện ở chỗ writer dựng body cho BE, không sửa API.

### Dịch vụ tìm tài liệu (`writer/research_service.py`, mới)
- `run(article)`: dùng `httpx` gọi `/v1/responses` như trên, `max_output_tokens` lấy từ `settings.research_max_tokens` (mặc định 16000), `timeout` `settings.research_timeout` (mặc định 200 giây), `reasoning` effort `medium`. Prompt `prompts/task-research.md` (mới): tìm 4–8 nguồn đáng tin về sản phẩm là gì, cấu tạo, loại, thông số thường gặp, công dụng, cách chọn, lưu ý; ưu tiên nguồn tiếng Việt rồi tiếng Anh; trả JSON đúng dạng `research_json`; mỗi fact kèm `sourceUrl`; không nhắc Hupuna.
- Parse `output_text`, bóc JSON, validate bằng pydantic; lỗi parse thì thử lại 1 lần; vẫn lỗi thì báo lỗi rõ ràng (không treo). Trích nguồn từ `annotations` nếu JSON thiếu.
- Ghi vào `ai_calls` như các lượt AI khác (task `research`).
- Không gửi dữ liệu công ty hay thông tin người dùng lên web; câu tìm chỉ chứa từ khóa chính và từ khóa phụ.

### Luồng
- Bài `page_type == "research"`: khi tạo dàn ý (`OutlineService.generate`), nếu chưa có `research_json` thì chạy tìm tài liệu trước, phát sự kiện tiến độ (SSE sẵn có trong `writer/sse.py`) "Đang tìm tài liệu trên web…", lưu kết quả, rồi lập dàn ý như thường. Thêm `POST /articles/{id}/research` để chạy lại thủ công ("Tìm lại tài liệu"), hỏi xác nhận trước khi ghi đè nếu đã có.
- `brief.reference()`: với kiểu `research` KHÔNG nạp file tay, KHÔNG nạp sản phẩm website, KHÔNG gọi `be.company()` hay `render_facts`; `<tham_khao>` = các fact từ `research_json` dạng `{"name": "web: <tiêu đề nguồn>", "text": ...}`; `hasContactChannel` = false.
- Prompt: thêm khối cho kiểu `research` trong `planner.md`, `writer.md`, `task-section.md`: "Bài về sản phẩm chưa có dữ liệu của công ty: chỉ dùng <tham_khao> nguồn web và kiến thức chung; không viết điều riêng về Hupuna (giá, giao hàng, bảo hành, kênh liên hệ, 'chúng tôi', mời mua, lời mời báo giá); thông số có số thì lấy từ <tham_khao> và nói theo tính chất khi nguồn khác nhau; không có mục mời mua; mục cuối là danh sách kiểm khi chọn". Không dùng `[CẦN BỔ SUNG: …]` cho thông tin công ty ở kiểu này.
- Rule: kiểu này bỏ qua các rule liên quan kênh liên hệ nếu API đã cho `hasContactChannel=false` (kiểm lại hành vi hiện có, không sửa rule nếu đã đúng).

### Giao diện (`apps/web`)
- Ô "Kiểu bài" (form tạo bài `writing/new` và mọi nơi sửa kiểu bài của bài): thêm option mới kèm một dòng giải thích dưới ô khi chọn: "AI sẽ tìm tài liệu trên web rồi viết. Bài không dùng dữ liệu công ty."
- Spinner (icon loading) bắt buộc cho mọi thao tác chờ: tạo `Spinner` trong `_components/ui.tsx` (SVG xoay, `aria-hidden`, kèm `role="status"` và chữ cho trình đọc màn hình). Dùng cho: nút Tạo bài, Lập dàn ý, Viết bài, Tìm tài liệu, Gợi ý link, AI sửa, Chấm kỹ, Lưu, Xuất, và các nút tương tự ở nghiên cứu từ khóa. Nút đang chạy: disabled, hiện spinner trước chữ ("Đang tìm tài liệu…"). Vùng chờ lâu (tìm tài liệu, dàn ý, viết) hiện khối trạng thái có spinner, chữ bước hiện tại và đã chờ bao nhiêu giây.
- Hiện danh sách nguồn đã tìm (tiêu đề + link, mở tab mới) trong thẻ Brief của bài kiểu này, kèm nút "Tìm lại tài liệu".
- Hiển thị lỗi tìm tài liệu bằng khối lỗi có nút "Thử lại"; không bao giờ để spinner quay vô hạn (hết thời gian thì báo lỗi).

### Cấu hình
`apps/writer/config.py` và `.env.example`: `RESEARCH_MAX_TOKENS=16000`, `RESEARCH_TIMEOUT=200`. Nới thêm giới hạn token của bước dàn ý cho kiểu này nếu đang dùng `MAX_TOKENS` thấp (kiểm tra `outline_service.py`).

## Kiểm tra

- `apps/writer`: test mới cho `research_service` (httpx giả: trả JSON hợp lệ, JSON hỏng rồi hợp lệ, JSON hỏng hai lần, HTTP lỗi, hết thời gian), cho `reference()` kiểu `research` (không có dữ liệu công ty), cho store migration, cho map `research`→`blog` khi gọi BE. `python -m pytest` toàn bộ qua.
- `packages/shared`: test schema chấp nhận `research`. `apps/web`: `npm run typecheck`, `lint`, `test`, `build` qua; thêm test cho phần logic thuần nếu có.
- Chạy thử thật một lần với `.env` hiện có: tạo bài kiểu này với từ khóa "khay xốp foam", kiểm tra `research_json` có nguồn thật, dàn ý không nhắc Hupuna.

## Cách làm

Surgical, không thêm dependency, không commit. Chữ giao diện tiếng Việt ngắn, tự nhiên.

## Ghi chú về Internal link

Đã có sẵn (commit 20c79c8): nút "Gợi ý link" sau khi viết, lấy đích từ catalog (`/catalog/link-targets`). Không thuộc đợt này.
