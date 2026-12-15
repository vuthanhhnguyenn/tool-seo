# Dữ liệu sản phẩm thật từ website cho bài viết

Ngày: 15/12/2026. Trạng thái: chờ duyệt.

## Mục đích

AI viết bài bằng dữ liệu sản phẩm thật của Hupuna (quy cách, bảng thông số, giá) thay vì tự đoán. Dữ liệu lấy từ plugin "API Sản phẩm" trên hupuna.com (`/wp-json/sp-api/v1/products`, khóa `SITE_PRODUCT_API_KEY`), không đọc sitemap.

Người dùng chốt:

- Chỉ đọc. Tool không bao giờ gọi POST/PUT/PATCH vào plugin, không ghi gì vào WordPress. Ô "Quyền ghi" của plugin để tắt.
- Web có giá thì AI được dùng giá đó. Luật mức 3 đổi: giá lấy từ ô "Thông tin của Hupuna" **hoặc** giá sản phẩm trên website.
- Làm cách A: dữ liệu sản phẩm đi vào khối `<thong_tin_hupuna>`.

## Đã có (làm trong phiên 15/12, chưa commit)

- `CatalogService.sync`: có khóa thì lấy sản phẩm qua plugin (`?full=1`, header `X-API-Key`), bỏ sitemap, xóa sitemap đã lưu; sản phẩm Rank Math noindex không làm đích link. Không có khóa thì như cũ (Woo Store + sitemap).
- Plugin 1.1.0 (`E:\Load\api-san-pham\api-san-pham\api-san-pham.php`): trả thêm `attributes` và `seo.robots`. Người dùng tự cài lên site.

## Vấn đề hiện tại (đo trên 292 sản phẩm, 15/12)

- Writer chỉ đưa 1.500 ký tự đầu mô tả (`site_products.py` `render_product`); 283/292 mô tả dài hơn, trung vị khoảng 7.700 ký tự. AI chủ yếu thấy đoạn giới thiệu bán hàng.
- 186/292 mô tả có bảng thông số; `toPlainText` dồn bảng thành một dòng, mất cột.
- Chọn sản phẩm chỉ bằng so từ trong tên (`match_products`, tối đa 3).
- Dữ liệu sản phẩm nằm trong `<tham_khao>` (mức 2), nên AI không được dùng giá hay coi đó là dữ kiện của Hupuna.
- Chưa lưu: giá (89 sản phẩm có), `short_description` (163), focus keyword Rank Math (292).

## Mục tiêu

1. Lưu thêm từ plugin: giá, mô tả ngắn, focus keyword; giữ cấu trúc bảng của mô tả.
2. Chọn đúng sản phẩm cho bài, ưu tiên focus keyword; người dùng xem và sửa được danh sách.
3. Sản phẩm đã chọn đi vào `<thong_tin_hupuna>` kèm giá và ngày đồng bộ, nên luật WR-60 (giá phải có trong dữ kiện) tự chấp nhận giá đó.
4. Cập nhật luật mức 3 ở CLAUDE.md và prompt.

## Không làm

- Cách B (mã nguồn từng sản phẩm, luật đối chiếu số theo từng sản phẩm): để sau.
- Bài viết, trang, danh mục qua plugin: plugin chưa có route, wp-json công khai vẫn dùng.
- Bài cũ: snapshot dàn ý đã đóng băng; chỉ dàn ý tạo mới (hoặc tạo lại) nhận dữ liệu mới.
- Trợ lý chat (`prompts/assistant.md`, "Bạn không biết giá"): không đổi.
- Lấy giá khi không có khóa (Woo Store): không.

## Không được xảy ra

- Bất kỳ request ghi nào tới WordPress.
- Giá của sản phẩm này gán cho sản phẩm khác: mỗi giá đứng cạnh tên sản phẩm của nó, không gộp.
- Khóa API ra trình duyệt hoặc vào log/URL (chỉ header, chỉ backend).
- Dữ liệu sản phẩm chen vào bài dưới dạng URL nội bộ hay mã.

## Các cách đã cân nhắc

- **A. Đưa vào `<thong_tin_hupuna>` (chọn).** Đi qua cổng mức 3 có sẵn: prompt đã nói giá chỉ theo khối này, WR-60 đã so giá với `facts`. Sửa ít nhất. Rủi ro: chọn nhầm sản phẩm thì số sai; giảm bằng chọn theo focus keyword và cho người dùng sửa danh sách.
- B. Nguồn có mã, AI dẫn mã cho từng câu có số, luật đối chiếu: kiểm chứng tốt hơn nhưng phải sửa đường evidence, rule, UI. Để sau.
- C. Chỉ tăng mức cắt và thêm giá: bảng vẫn vỡ, vẫn là mức 2, dễ trộn số.

## Thiết kế

### 1. Lưu dữ liệu (apps/api, catalog)

- `CatalogProduct` / `ProductDoc` thêm (tùy chọn, chỉ có khi lấy qua plugin): `price?: string` (số VNĐ dạng chuỗi như plugin trả, rỗng thì bỏ), `shortDescription?: string`, `focusKeyword?: string`.
- `description` của sản phẩm lấy qua plugin giữ cấu trúc: hàm mới `toStructuredText(html)` trong `html.ts`: mỗi `<tr>` thành một dòng, các ô nối bằng ` | `; `<p>`, `<br>`, `<li>`, `<h1-6>` thành xuống dòng; bỏ script/style; giải mã entity; gộp khoảng trắng trong dòng, bỏ dòng rỗng lặp. `toPlainText` giữ nguyên cho tên và nhánh Woo Store.
- `GET /catalog/products` trả thêm các trường mới (writer đọc qua `be.products()`).
- Ngày đồng bộ: dùng `syncedAt` đã có của sản phẩm.
- Chỉ dùng GET. Test của `CatalogService` khẳng định mọi request tới plugin là GET.

### 2. Chọn sản phẩm cho bài (apps/writer)

- Thứ tự: (1) sản phẩm có `focusKeyword` gấp-dấu bằng hoặc chứa trọn từ khóa chính của bài, hoặc từ khóa chính chứa trọn focus keyword đó; (2) sản phẩm khớp tên như `match_products` hiện tại. Tối đa 3, bỏ trùng.
- Bài có thêm `product_ids: list[int] | None`. `None` = tự chọn như trên; danh sách (kể cả rỗng) = dùng đúng danh sách người dùng chọn, bỏ id không còn trong catalog.
- API writer: `PUT /writing/articles/{id}/products` nhận `{productIds: number[] | null}`; trả về bài. Nest chuyển tiếp như các route `/writing/*` khác.
- Lô (batch): luôn tự chọn.

### 3. Đưa vào prompt

- `render_facts(article, company, products)` thêm phần cuối:

  ```
  Sản phẩm trên website Hupuna (đồng bộ ngày DD/MM/YYYY):
  - Tên: …
    URL: …
    Giá: 12.000đ            (chỉ khi có giá)
    Quy cách: Khổ: 40x30x20; …
    Tóm tắt: …
    Mô tả: … (giữ dòng bảng "ô | ô | ô")
  ```

  Mỗi sản phẩm tối đa 4.000 ký tự (tóm tắt, quy cách, giá không bị cắt; cắt phần mô tả), cả phần tối đa 10.000 ký tự.
- Sản phẩm đã đưa vào `<thong_tin_hupuna>` thì không đưa lại vào `<tham_khao>`.
- Vì `render_facts` đi vào evidence `company` của snapshot (`research_service.context_evidence`), giá đi theo snapshot tới `DraftService._references` → `facts` → WR-60 mà không cần sửa rule.
- Prompt (`writer.md`, `planner.md`, `task-section.md` theo chỗ đang nói "giá chỉ theo <thong_tin_hupuna>"): thêm một câu: giá sản phẩm trong khối này là giá trên website tại ngày đồng bộ; khi viết giá, ghi là giá tham khảo và gắn đúng tên sản phẩm; không suy ra giá cho quy cách hay sản phẩm khác.

### 4. Giao diện (apps/web, trang bài)

- Ở thẻ Brief của bài, trước khi tạo dàn ý: danh sách "Sản phẩm dùng cho bài" (tên, giá nếu có, ngày đồng bộ), nhãn "tự chọn" hoặc "đã sửa"; nút bỏ từng sản phẩm, ô tìm để thêm sản phẩm từ catalog, nút "Về tự chọn".
- Sửa danh sách sau khi đã có dàn ý: nhắc rằng cần tạo lại dàn ý để dữ liệu mới có hiệu lực (snapshot đã đóng băng).

### 5. Luật và tài liệu

- CLAUDE.md, mục "Quy tắc bắt buộc với AI", mức (3): thêm "giá có thể lấy từ giá sản phẩm trên website (API sản phẩm, chỉ đọc)". Bảng "Nguồn dữ liệu": thêm dòng plugin API sản phẩm; dòng "Trang sản phẩm trên website" ghi rõ là dự phòng khi không có khóa.
- Memory `writing-architecture-v2`: ghi lại quyết định đổi mức 3 ngày 15/12.

## Để người làm tự quyết

- Cách tô vàng giá trong trình sửa bài (dùng lại cơ chế tô vàng thông số nếu có).
- Bố cục cụ thể của danh sách sản phẩm trong thẻ Brief.
- Tên hàm, chia file trong writer.
