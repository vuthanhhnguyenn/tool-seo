# Writer đọc sản phẩm thật từ website Hupuna

Ngày: 2026-12-12. Phạm vi: `apps/writer` (Python) + prompt. Không đổi `apps/api`.

## Vấn đề

Bài #21 ("khay xốp foam") viết sai: AI gán thông số tấm xốp nguyên liệu cho khay, bịa dòng "khay EVA", ghi độ dày 25 mm
(website chỉ có 2/3/5/10/20 mm). Nguyên nhân: dữ kiện chỉ đến từ 7 file tay trong `data/knowledge`, không có nguồn xác nhận sản phẩm có thật.

## Hướng đã chốt với người dùng

- Không thêm bước hay màn hình cho người dùng. Mỗi bài tự tra dữ liệu sản phẩm thật của website theo từ khóa.
- Dữ liệu lấy từ catalog đã có sẵn ở API: `GET /catalog/products` (Mongo, đồng bộ từ WooCommerce, có `name`, `url`, `attributes`, `description`; không có giá). Không viết crawler mới, không để writer gọi thẳng hupuna.com.
- Sản phẩm không có trong catalog hay tài liệu: AI viết kiến thức chung, chỗ chưa chắc ghi `[CẦN BỔ SUNG: …]`, không dựng số liệu.
- Anti-goal: bài có thông số hay dòng sản phẩm mà cả tài liệu lẫn website đều không nêu.
- Non-goal: bước AI riêng "hiểu sản phẩm"; tự cập nhật catalog (đã có `POST /catalog/sync`).

## Thay đổi

1. `writer/be_client.py`: thêm `products()` gọi `GET /catalog/products`.
2. `writer/site_products.py` (mới): `match_products(products, keywords, limit=3)` và `render_product(p)`.
   - So khớp bằng `fold()` của `writer/knowledge.py`; điểm = số từ của từ khóa (bỏ từ dưới 2 ký tự) xuất hiện nguyên từ trong tên sản phẩm; lấy điểm ≥ 2 từ (hoặc bằng số từ nếu từ khóa 1 từ), điểm cao trước, hòa thì tên ngắn trước.
   - `render_product`: dạng `{"name": "website: <tên>", "text": "Tên: …\nURL: …\nThuộc tính: a: x, y; …\nMô tả: <tối đa 1500 ký tự>"}`.
3. `writer/brief.py::reference()`: docs = knowledge (như cũ) + sản phẩm site. Tổng độ dài tài liệu vẫn trong `MAX_CHARS` của knowledge (cắt phần site trước). Lỗi `BeError` khi gọi products thì bỏ qua (docs chỉ còn knowledge). Cache danh sách sản phẩm trong `BeClient` 10 phút để không tải 291 sản phẩm mỗi lượt.
4. Prompt (`prompts/planner.md`, `prompts/writer.md`, `prompts/task-section.md`): trong `<tham_khao>`, nguồn "website:" là sản phẩm thật của Hupuna; khi mâu thuẫn với file tay thì theo website; sản phẩm không có trong `<tham_khao>` thì chỉ viết kiến thức chung và ghi `[CẦN BỔ SUNG: …]` cho thông số hoặc chủ trương riêng của Hupuna, không tự thêm loại sản phẩm hay con số.
5. `data/knowledge/xop.md`: sửa độ dày thành 2, 3, 5, 10, 20 mm (theo website); bỏ 25 mm.

## Kiểm tra

- `tests/test_site_products.py`: khớp "khay xốp foam" tìm đúng khay/xốp, từ khóa lạ trả rỗng, giới hạn 3, cắt mô tả.
- `tests/test_brief.py`: `reference()` có cả file tay lẫn sản phẩm site; BE lỗi thì chỉ còn file tay.
- `tests/test_be_client.py`: `products()` và cache.
- Chạy `python -m pytest` trong `apps/writer`, tất cả phải qua. Không đụng test hiện có ngoài việc sửa fake BE cho có `products()`.

## Cách làm cho người triển khai

Surgical: chỉ chạm các file trên. Không sửa `apps/api`. Không commit. Văn bản người dùng thấy bằng tiếng Việt.
