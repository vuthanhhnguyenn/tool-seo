# Gợi ý link nội bộ và link ngoài cho bài viết

Ngày: 2026-12-11. Trạng thái: bản nháp, chờ duyệt.

## Mục đích

Bài xuất ra hiện không có link nào: prompt viết bài cấm link, bộ chấm không có luật về link, marketing phải tự chèn trong WordPress. Người dùng muốn bài mang sẵn:

- **Link nội bộ** tới bài, trang, sản phẩm khác của hupuna.com.
- **Link ngoài** ("backlink" theo cách người dùng gọi; chốt nghĩa 2026-12-11): link từ bài ra nguồn ngoài uy tín.

Link từ trang khác trỏ về Hupuna (backlink theo nghĩa offsite) nằm ngoài bài, không làm ở đây.

Thay đổi phạm vi: `CLAUDE.md` ghi internal link, backlink, anchor text và rule onpage về link là ngoài phase 1. Người dùng yêu cầu ngày 2026-12-11; khi làm phải sửa mục đó trong `CLAUDE.md`.

## Nguồn tham khảo (voviethoang.top) và điều rút ra

- "Viết bài chuẩn SEO": ít nhất 3 link nội bộ mỗi bài; anchor chứa từ khóa liên quan; đặt trong thân bài, đúng ngữ cảnh; link ngoài tới nguồn liên quan, chất lượng.
- "Yoast SEO": công cụ gợi ý bài liên quan để link; link nội bộ phân bổ sức mạnh giữa các bài.
- "Nghiên cứu từ khóa", "Xây dựng outline": không có quy tắc về link.

## Mục tiêu

- Sau khi bài có bản viết, tool đề xuất 3 đến 5 link nội bộ và 0 đến 2 link ngoài, mỗi link gắn vào một cụm chữ có sẵn trong bài.
- Người dùng nhận hoặc bỏ từng đề xuất; nhận thì link được ghi vào danh sách link của bài, lưu thành phiên bản mới như các lần sửa khác.
- Bản xuất HTML mang link.
- Bộ chấm có luật về link (mức W, gợi ý).

## Không làm

- Backlink offsite, anchor text cho trang khác, theo dõi link gãy.
- Sửa link trong bài cũ trên WordPress, hay link từ bài cũ về bài mới (Yoast làm việc này).
- Ghi gì vào WordPress.

## Thất bại dù vẫn chạy được

- Có link tới URL không tồn tại hoặc AI tự nghĩ ra.
- Có link tới đối thủ trực tiếp.
- Link tự chèn vào bài mà người dùng chưa nhận.
- Anchor là "tại đây", "xem thêm" hay cả câu dài.

## Cách làm đã cân nhắc

| Cách | Mô tả | Được | Mất |
|---|---|---|---|
| **A. Gợi ý sau khi viết, người dùng nhận/bỏ (đã chọn)** | Code tìm ứng viên trong dữ liệu đã lưu; AI chọn trang đích và cụm anchor có sẵn trong bài; UI hiện đề xuất như "AI sửa" | Không có URL bịa; giữ nguyên tắc người duyệt; dùng lại luồng sửa có sẵn | Thêm một bước sau khi viết |
| B. Lên link ở dàn ý | Dàn ý gán trang đích cho mục; AI viết link khi viết | Anchor tự nhiên hơn | AI có thể đặt sai, bước biên tập có thể cắt mất link; khó sửa từng link |
| C. Chỉ liệt kê trang nên link | Người dùng tự chèn | Rẻ nhất | Marketing vẫn làm phần lớn việc |

Người dùng chọn A ngày 2026-12-11. B có thể thêm sau.

## Thiết kế (cách A)

### Nguồn trang đích

- **Nội bộ**: dữ liệu đã đồng bộ trong Mongo: `site_posts` (917 bài, 16 trang, có `title`, `url`) và `products` (291 sản phẩm, có `name`, `url`). Writer đã có `be_client.site_posts(q)` gọi `GET /catalog/posts`; cần thêm cách tìm cả sản phẩm (endpoint mới hoặc mở rộng endpoint này).
- Bỏ: trang chính sách, liên hệ, trang chủ, chính trang đang viết (nếu bài đã có trên web), URL đã link trong bài.
- **Ngoài**: bản đầu chỉ lấy từ danh sách người dùng cấu hình (`EXTERNAL_LINKS` trong `.env` của writer, mỗi mục có tiêu đề và URL, mặc định rỗng). Không có thì không đề xuất link ngoài. Dùng các trang top Google của lượt đọc đối thủ làm nguồn là việc để sau (phải loại đối thủ trực tiếp).

### Chọn ứng viên (code, không AI)

- Chấm điểm mỗi trang đích theo độ trùng từ (bỏ dấu) giữa tiêu đề/tên của trang với từ khóa chính, từ khóa phụ và heading của bài. Lấy tối đa 20 ứng viên nội bộ, 10 ứng viên ngoài.
- Logic thuần, có test.

### Đề xuất (một lượt AI)

- Prompt mới trong `apps/writer/prompts/` (ví dụ `task-links.md`), gọi qua lớp LLM hiện có, output JSON validate bằng schema, retry khi lỗi như các bước khác.
- Đầu vào: bài theo từng mục, danh sách ứng viên (id, tiêu đề, loại: bài/trang/sản phẩm/ngoài).
- Đầu ra: mỗi đề xuất gồm `sectionIndex`, `anchor` (cụm chữ có nguyên văn trong mục đó, 2 đến 8 từ), `targetId` (phải thuộc danh sách ứng viên), `reason`.
- Code kiểm tra trước khi hiện: anchor có thật trong mục và chưa nằm trong link khác; target thuộc ứng viên; mỗi URL một lần; mỗi mục tối đa 2 link; không gắn link vào H1, heading, mở bài câu đầu tiên; anchor không thuộc danh sách chữ cấm ("tại đây", "xem thêm", "click"...). Đề xuất không qua thì bỏ, ghi lý do.
- Ưu tiên: ít nhất 1 link tới trang sản phẩm hoặc danh mục liên quan nếu có ứng viên.

### Lưu và hiển thị (đổi 2026-12-11 sau khi rà luật và prompt)

Ban đầu định chèn link vào văn bản mục dạng markdown. Rà luật và prompt cho thấy cách đó vỡ:

- Luật `WR-31` (mức H, chặn duyệt) báo mọi `https?://`, `www.` và tên miền `.vn/.com/.net/.org` trong thân bài, kể cả URL của link và anchor kiểu "hupuna.com".
- Phép khớp trích dẫn của luật và của các luồng "AI sửa", rà bài, biên tập (`quote not in text`) hỏng với câu có link.
- Bốn prompt viết lại chữ (`task-refine/review/edit/section-fix`) không bảo giữ link; bước biên tập chỉ bảo vệ từ khóa nên link có thể mất.
- `writer.md` ghi "Không link…" và phải giữ.

**Cách làm đã chốt:** link lưu riêng cạnh bài, không nằm trong văn bản.

- `DraftDoc.links: [{ sectionIndex, anchor, url, kind }]` (`sectionIndex` -1 là mở bài; `kind`: `internal` hoặc `external`), nằm trong nội dung phiên bản nên đổi link là một phiên bản mới và phải duyệt lại như mọi sửa đổi khác.
- Văn bản mục không đổi, nên `WR-31`, mật độ từ khóa, đếm từ, các luồng AI sửa đều chạy như cũ.
- Server giữ `links` qua các lần lưu thân bài (`save` chép từ bản cũ), viết lại mục và khôi phục phiên bản. Chỉ `PUT /draft/links` và luồng gợi ý đổi danh sách.
- Link "còn hiệu lực" khi `anchor` còn nguyên văn trong đúng mục (lần xuất hiện đầu tiên không nằm trong link khác). Anchor bị sửa mất thì link tự rơi khi xuất và khi chấm; giao diện báo "anchor đã đổi".
- Xuất HTML: trước khi render markdown, chèn `[anchor](url)` vào bản sao văn bản của từng mục theo danh sách link còn hiệu lực. Link ngoài xuất `target="_blank" rel="noopener"` (dofollow, mặc định chốt 2026-12-11), link nội bộ không có `target`.
- UI: nút "Gợi ý link" ở thanh công cụ; kết quả là một danh sách đề xuất (anchor, trang đích, lý do, mục) với "Nhận" / "Bỏ", và một danh sách "Link trong bài" với nút xóa và nhãn "anchor đã đổi" khi cần. Không gạch chân trong ô soạn ở bản đầu.

### Luật trong bộ chấm (Nest, `apps/api/src/core/rules`, mức W)

Bộ chấm nhận thêm `links` trong `ArticleCheckRequest` và chỉ tính link còn hiệu lực:

- Ít hơn 3 link nội bộ (theo `kind`, không đoán theo tên miền).
- Một URL lặp lại trong bài.
- Anchor là chữ cấm.
- Bỏ luật "link tới đối thủ" khỏi bản đầu: link ngoài chỉ lấy từ danh sách cấu hình nên không cần.
- `writer.md` giữ "Không link…": AI viết vẫn không tự chèn link; link chỉ đến từ bước gợi ý.

## Ràng buộc

- Không thêm thư viện. Prompt để trong file riêng. Output AI luôn validate.
- Tool không ghi gì vào WordPress.
- Test cho phần thuần: chấm ứng viên, kiểm tra đề xuất, chèn markdown link, luật mới.

## Để người làm tự quyết

- Endpoint tìm sản phẩm: mở rộng `/catalog/posts` hay thêm `/catalog/link-targets`.
- Model cho bước gợi ý link (theo cấu hình model theo tác vụ trong `apps/writer/.env`).
- Cách hiển thị đề xuất trong cột chấm điểm.
