# Bài viết đúng trọng tâm, đủ nội dung, giọng Việt tự nhiên

Ngày 2026-12-10. Sửa giai đoạn C (`apps/writer`) và bộ rule dàn ý (`apps/api/src/core/rules/outline`). Nối tiếp `2026-12-08-writing-architecture-v2-design.md`.

## Vì sao

Bài #16 "Màng PE là gì?" bị đánh giá lan man. Đọc dàn ý gốc (phiên bản 57) thấy lỗi sinh từ dàn ý trước khi viết:

- Lõi phi 52/76 nằm trong "Phải nói" của mục 3 và mục 4; quấn tay hay máy rải ở 4 mục.
- Bộ từ khóa dài có rác: "Câu hỏi thường gặp về màng PE" (một heading của đối thủ) thành mục H2 FAQ trùng với khối FAQ; "giá màng pe nhà kính", "giá màng pe chống thấm 3 lớp", "màng pe bảo linh" (tên đối thủ) được giao cho các mục.
- Khi viết, model nhỏ thêm câu chốt rỗng ("Việc… giúp…"), lặp lời mời báo giá, bẻ câu để nhét từ khóa, in đậm dày.
- Nội dung thiếu thứ người đọc cần: bảng so sánh các loại, khổ phổ biến, chiều dài theo định lượng; FAQ trả lời không tới.

Người dùng còn muốn: giọng tiếng Việt chuẩn hơn (tham khảo `github.com/cuongducle/viet-humanize`), nội dung đủ theo cách viết bài SEO, và FAQ không phụ thuộc PAA, luật FAQ chỉ cảnh báo.

## Mục tiêu

- Mỗi thông tin nằm ở đúng một mục; không mục H2 FAQ trùng khối FAQ.
- Từ khóa phụ, từ khóa dài lạc chủ đề hoặc là heading, tên đối thủ không vào bài.
- Bài có đủ các phần người đọc cần theo ý định (xem "Nội dung bài SEO").
- Giọng Việt tự nhiên: bớt khuôn sáo, câu chốt rỗng, liên từ sách vở, từ khoa trương.
- FAQ do AI chọn theo câu khách hay hỏi; PAA chỉ là gợi ý. Luật FAQ chỉ còn mức W.
- Model dàn ý và model viết mạnh hơn, chọn sau khi chạy thử trên bài #16.

## Không làm

- Không đổi kiến trúc viết song song, bước rà cả bài, quy tắc 3 mức dữ kiện.
- Không thêm dependency, không chạy `vi_scan.py` trong tool (chỉ lấy ý tưởng và danh sách cụm).

## Nội dung bài SEO (căn cứ)

Theo hướng dẫn "Creating helpful, reliable, people-first content" của Google Search Central: nội dung có thông tin riêng, phủ chủ đề đủ và thực chất, người đến thẳng trang vẫn thấy đủ; không làm ra chủ yếu để kéo lượt tìm. Theo các hướng dẫn viết cho đoạn trích nổi bật (Search Engine Land, Semrush, HubSpot): trả lời ngay câu đầu ("X là…" rồi 2–3 dữ kiện chính, khoảng 40–60 từ), so sánh thì dùng bảng hoặc danh sách, không lặp từ khóa máy móc.

Dàn ý phải có, tùy ý định:

| Phần | informational | commercial | transactional |
|---|---|---|---|
| Trả lời thẳng ở mục đầu (định nghĩa hoặc kết luận, 40–60 từ) | có | có | có |
| Phân loại kèm bảng so sánh khi có từ 2 loại trở lên | có | có | khi cần |
| Thông số, quy cách cụ thể lấy từ tài liệu tham khảo | khi có | có | có |
| Cách chọn: tiêu chí kèm số hoặc ngưỡng, một mục duy nhất | có | có | có |
| Cách dùng hoặc các bước | khi hợp | khi hợp | không |
| Lỗi thường gặp khi chọn, dùng | khi hợp | có | không |
| Tình huống ví dụ (ai dùng loại nào) | không bắt buộc | có | không bắt buộc |
| Giá, cách đặt hàng | không | khi hợp | có |
| FAQ: câu khác với các mục, trả lời thẳng | có | có | có |

## Thay đổi

### Bộ từ khóa của brief (`apps/writer/writer/keywords.py`)

- Bỏ khỏi từ khóa dài và từ khóa phụ: chuỗi có dấu "?" hoặc kết thúc kiểu câu hỏi đầy đủ dài hơn 10 từ, chuỗi giống heading ("câu hỏi thường gặp", "tổng quan", "giới thiệu"), chuỗi chứa tên đối thủ trong thông tin công ty.

### Dàn ý (`apps/writer/prompts/planner.md`, `task-outline.md`, `outline_service.py`)

- Thêm bảng "Nội dung bài SEO" ở trên vào prompt, theo ý định.
- Mỗi thông tin (thông số, tiêu chí, cách chọn) chỉ ở một mục; "cách chọn" chỉ một mục.
- Từ khóa phụ, từ khóa dài khác công dụng hoặc chủ đề của bài thì bỏ, không gán.
- Không mục H2 nào là FAQ; code bỏ mục có heading kiểu "Câu hỏi thường gặp" và đưa câu hỏi của nó vào FAQ.
- FAQ: AI chọn 3–6 câu khách hay hỏi về chủ đề, không trùng các mục; PAA chỉ là gợi ý. Bỏ `keep_paa` (code đang xóa câu không có trong PAA).
- Trường mới cho mục: `format` (`doan`, `bang`, `danh_sach`, `cac_buoc`), để mục so sánh viết thành bảng.

### Luật dàn ý (`apps/api/src/core/rules/outline/brief.rules.ts`)

- OL-10 thành W và không còn đòi câu trong PAA: chỉ cảnh báo khi FAQ ít hơn 3 hoặc nhiều hơn 6 câu, hoặc câu FAQ trùng heading một mục.
- Thêm OL-25 (W): hai mục có "Phải nói" trùng nhau (cùng từ chính sau khi bỏ từ chung, ví dụ cùng "lõi phi 52").

### Viết bài (`apps/writer/prompts/writer.md`, `task-section.md`, `task-intro.md`, `task-faq.md`)

- Giọng (học từ viet-humanize, viết lại theo bối cảnh bài bán hàng bao bì):
  - Giữ nghĩa trước khi sửa giọng; không thêm dữ kiện để nghe cụ thể hơn; giữ "có thể" khi không chắc.
  - Tránh: "hãy cùng…", "dưới đây là…", "không chỉ… mà còn", "đóng vai trò…", "được xem là", "chuyên gia cho rằng", "một trong những… nhất", "qua đó khẳng định", từ khoa trương (tối ưu, vượt trội, toàn diện, đột phá, nâng tầm, mang đến, sở hữu), "quý khách".
  - Liên từ sách vở ("ngoài ra", "bên cạnh đó", "hơn nữa", "đồng thời", "tóm lại") chỉ khi đúng quan hệ ý, không mở câu liên tiếp bằng chúng.
  - Động từ hành chính ("tiến hành", "thực hiện", "đảm bảo") thay bằng động từ cụ thể.
  - Không gạch ngang dài, dấu chấm phẩy, nhãn in đậm kèm hai chấm mở câu.
- Nội dung:
  - Không câu chốt rỗng cuối đoạn ("Việc… giúp…", "Cách làm này…", "Nắm rõ… giúp bạn…").
  - Lời mời báo giá tối đa một lần cả bài, chỉ ở mục cuối; bài informational không bán hàng ở thân bài.
  - Từ khóa không vào câu tự nhiên thì bỏ; không bẻ câu, không in đậm từ khóa; in đậm tối đa một cụm mỗi mục.
  - Có số trong tài liệu thì dùng số; mục `format: bang` viết bảng markdown.
- FAQ: câu đầu trả lời thẳng câu hỏi; không "như đã nêu ở trên"; có số thì nêu số.
- Bổ sung cụm khuôn sáo trên vào `phrases.vi.json` để WR-08 (W) bắt.

### Model

- Chạy thử trên bài #16, không ghi database: dàn ý bằng Claude Haiku 5.5 (hiện tại), Qwen3.8-max, GLM-5.3; viết 3 mục bằng qwen3.8-flash (hiện tại), Qwen3.8-max, GLM-5.3, cùng prompt mới. Người dùng đọc cạnh nhau rồi chọn; đổi qua `MODEL_PLANNING`, `MODEL_WRITING` (mặc định trong `config.py` và `.env.example`).

## Tôi tự chốt (người dùng xem lại)

- Thêm trường `format` cho mục thay vì để AI tự quyết lúc viết.
- OL-25 chỉ là W.
- Chỉ lấy ý tưởng và danh sách cụm từ viet-humanize, viết lại bằng lời của mình cho bài SEO bao bì; không chép nguyên văn.

## Kiểm tra sau khi làm

- Test: lọc rác bộ từ khóa; bỏ mục FAQ; FAQ không bị xóa khi ngoài PAA; OL-10 mức W; OL-25 bắt hai mục cùng nói "lõi phi 52".
- Tạo lại dàn ý và bài #16 với model đã chọn: không mục nào lặp nội dung mục khác, không từ khóa "nhà kính", "chống thấm", "bảo linh", có bảng so sánh các loại, FAQ trả lời thẳng.
