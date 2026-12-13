# Làm lại UI màn Nghiên cứu từ khóa và màn Viết bài (học theo AIKTP)

Ngày: 2026-12-11. Trạng thái: chờ duyệt.

## Vì sao

Hai màn chính của tool (nghiên cứu từ khóa `/research/[id]`, viết bài `/writing/[id]`) chạy đúng nhưng nhìn như một đống ô, nút rớt dòng, cột cuộn lồng nhau, chữ trộn Anh Việt và có câu văn AI. Người dùng (intern trình bày cho team marketing) muốn hai màn này nhìn và dùng giống AIKTP, gần như copy cũng được, miễn khớp pipeline hiện tại.

## Mục tiêu

1. Màn viết bài trông như đang sửa một bài viết liền mạch: khung soạn chiếm phần lớn bề ngang, heading hiện như bài thật, điểm SEO ở cột phải kiểu AIKTP.
2. Màn nghiên cứu từ khóa: số liệu bấm để lọc, tab lọc kèm số đếm, mỗi dòng một lý do ngắn và một nút chính, thanh thao tác hàng loạt không bao giờ rớt dòng.
3. Hết lỗi bố cục ở hai màn ở các bề rộng 768, 1024, 1280, 1536 px: không rớt dòng nút, không lệch cột, không cuộn lồng, không tràn ngang.
4. Chữ hướng dẫn ngắn, tiếng Việt, nói việc cần làm. Không câu văn AI.

## Không làm

- Không thêm thư viện soạn thảo (Tiptap, Lexical...). Văn bản mỗi mục vẫn là markdown trong textarea.
- Không đổi API, schema, cách lưu, cách writer viết song song từng mục.
- Không đổi luồng 4 bước (dàn ý, viết, kiểm tra, duyệt và xuất) hay quy tắc chặn duyệt.
- Không làm lại các màn khác (trang chính, dữ liệu, đối thủ, quản lý rule). Chỉ sửa chỗ dùng chung nếu cần cho hai màn này.
- Không thêm tính năng mới của AIKTP mà pipeline không có (ảnh AI, đăng CMS, độ khó KD, quét radar).

## Điều cấm (làm xong mà dính là hỏng)

- Mất khả năng viết lại một mục, sửa đoạn bôi đen, nhận/bỏ đề xuất sửa, điền `[CẦN BỔ SUNG]`, tô vàng thông số.
- Gạch chân lỗi trong chữ bị lệch so với chữ (lớp tô nằm dưới textarea phải khớp từng dòng).
- Chữ hướng dẫn nghe như quảng cáo hay AI ("tối ưu toàn diện", "mở khóa tiềm năng", "Quick Wins").

## Các cách đã cân nhắc

1. **Khung soạn liền cả bài thật** (một tài liệu rich-text như AIKTP). Cần thư viện lớn; phải tách lại thành từng mục mỗi lần lưu vì writer, rule, phiên bản và link (theo `sectionIndex`) đều làm theo mục. Rủi ro cao nhất.
2. **Trông như một bài liền, bên dưới vẫn từng mục.** Bỏ khung thẻ, các mục nối nhau, thanh công cụ hiện khi rê chuột, bôi đen để AI sửa (đã có `SelectionMenu`). Không đổi dữ liệu. **Người dùng chọn cách này.**
3. **Giữ thẻ, chỉ sửa lỗi và chữ.** Rẻ nhất nhưng không ra cảm giác viết bài.

## Màn Viết bài (`/writing/[id]`, bước "Viết" và "Kiểm tra")

Bố cục ở ≥1280 px: `mục lục 12rem | bài viết (phần còn lại) | điểm 20rem`. Ở 1024–1279: mục lục ẩn thành nút "Mục lục" mở danh sách thả xuống ở đầu bài; cột điểm giữ nguyên. Ở 768–1023: một cột, điểm mở bằng nút "Điểm SEO" (panel trượt đã có).

### Thanh trên cùng của bài (dính khi cuộn)

Như thanh của AIKTP: tên bài + "1.046 từ · 6 mục · Bản nháp" bên trái; bên phải các nút chính theo bước. Bước Viết: `AI sửa lỗi chặn (n)` (nút chính khi n>0), `Rà lại cả bài`, menu `Thêm` (viết lại cả bài, AI bỏ các chỗ thiếu, lịch sử phiên bản), trạng thái lưu. Thanh này thay khối nút đang nằm trong một card riêng. Không rớt dòng: nút phụ dồn vào `Thêm` khi hẹp.

### Thân bài

- Một khối trắng duy nhất, lề trong rộng như trang giấy, chữ 16px, dòng 1.75.
- Trên cùng: phần Title SEO / Meta / Slug / H1 thu gọn thành một khung "Thẻ Google" có xem trước kiểu kết quả Google (title xanh, URL, meta xám) và nút "Sửa" mở ra các ô như hiện nay. Gợi ý AI cho title/meta vẫn ở đó.
- Sau đó: sapo, rồi từng mục. Mỗi mục: heading hiện đúng cỡ H2/H3 (không còn huy hiệu "H2" xanh), chữ ở textarea không viền, nền trong suốt; viền và nền nhạt chỉ hiện khi rê chuột hoặc đang gõ.
- Rê chuột vào một mục: thanh nhỏ nổi ở góc phải trên của mục: `Viết lại mục` · `Nhờ AI sửa` · số từ. Bàn phím: thanh hiện khi mục có focus.
- Bôi đen chữ: hiện `SelectionMenu` ngay dưới đoạn (đã có), đầu menu ghi "AI sửa đoạn đã chọn".
- Lỗi của mục không còn là từng dòng dài dưới ô. Mỗi lỗi là một tag nhỏ (mã luật, ví dụ `WR-23`) ở cuối mục, kèm gạch chân chữ liên quan trong văn bản. Rê chuột hoặc focus vào tag mới hiện lời nhắn đầy đủ cùng hai nút `AI sửa` và `Cho qua`. Chỉ lỗi chặn duyệt (mức H) hiện sẵn một dải màu đỏ mảnh. Đề xuất sửa (diff) khi AI đã đưa ra vẫn nằm dưới mục, gọn trong một khung xám nhạt. Việc này theo phản hồi của người dùng ngày 11/12: "ghi tag nhỏ thôi, hover mới thấy".
- Gạch chân phải khớp chữ: lớp đánh dấu và ô nhập dùng chung một bộ class (font, đệm, line-height); kiểm lại ở 768 và 1280 px.
- Đang viết (stream): mục đang viết có con trỏ nhấp nháy như bây giờ; mục chưa tới hiện chữ xám "Chờ viết".
- FAQ ở cuối bài, cùng kiểu chữ, câu hỏi in đậm, câu trả lời ngay dưới.

### Cột điểm (phải)

Theo AIKTP: đồng hồ điểm, dưới là các thanh nhóm (dùng nhóm đã có trong `ScorePanel`: onpage, từ khóa, lỗi chặn, gợi ý), dưới nữa là danh sách tiêu chí xổ ra được. Cột dính theo màn hình (`sticky`) và **không có thanh cuộn riêng**; danh sách dài thì xổ/thu theo nhóm. Bấm một dòng checklist hoặc một từ khóa thì cuộn tới chỗ liên quan trong bài (từ khóa đã có; checklist thêm mới).

### Mục lục (trái)

Dưới 1280 px mục lục và cột điểm thu thành nút mở panel, phần bài giữ chỗ chính. Danh sách tiêu đề mục, chữ nhỏ, mỗi mục một dòng (cắt bớt bằng dấu …, tên đủ hiện khi rê chuột), chấm đỏ nếu mục có lỗi chặn, chấm cam nếu có gợi ý. Bấm để cuộn tới. Dính theo màn hình.

### Thanh bước

Giữ nguyên logic `articleSteps`: bước đang mở là vòng tròn rỗng có số, bước xong có dấu tích. Lúc đầu tôi tưởng "Kiểm tra đã tích mà Viết chưa tích" là lỗi; đọc code thì đó là hành vi đúng (bước đang mở không tích), nên không sửa.

## Màn Nghiên cứu từ khóa (`/research/[id]`)

- **Ô số liệu đầu trang** (thay khối tổng quan hiện tại): 4 ô `Tất cả từ` · `Cần xem` · `Cụm` · `Đã loại`, số to, một dòng chú thích ngắn. Bấm ô nào thì bảng lọc theo ô đó (dùng lại bộ lọc đã có ở cột trái). Ô đang chọn có viền đậm.
- **Bảng từ khóa**: hàng tab lọc kèm số đếm ngay trên bảng (`Tất cả 29` · `AI chưa chắc 3` · `Từ AI đề xuất 12` · `Chưa có lượt tìm 29`), thay các nút lọc rời. Bảng dùng cuộn của trang, không cuộn riêng; tiêu đề cột dính khi cuộn. Cột lượt tìm và ghi chú có bề rộng cố định, căn phải số. Chữ trong các ô căn giữa theo chiều dọc như huy hiệu bên cạnh.
- **Đầu cụm**: tên cụm, ý định, tổng lượt tìm, một câu lý do của AI (đã lưu), và đúng một nút chính `Viết bài cho cụm này`; `Sửa cụm`, `Gộp vào…`, `Nghiên cứu đối thủ` vào menu `Thêm`.
- **Thanh thao tác hàng loạt** (lỗi trong ảnh của người dùng): dính đáy, một hàng duy nhất: `Đã chọn n` · `Giữ` · `Loại` · menu `Thêm` (chuyển sang cụm, đặt làm từ chính, bỏ chọn tất cả) · bên phải `Nghiên cứu đối thủ` · `Viết bài luôn`. Không bao giờ rớt dòng ở ≥768 px.
- **Cột trái** (danh sách cụm): tên cụm một dòng, cắt bằng …, tên đủ khi rê chuột.
- **Thanh thao tác hàng loạt là một dock** gắn đáy khung trang, không phủ lên hàng cuối của bảng (bảng có đệm dưới bằng chiều cao dock).
- **Nhãn nguồn từ AI**: từ do AI đề xuất có nhãn rõ ở bảng, kèm trạng thái đã duyệt hay chưa (đã có nhãn "AI đề xuất, chưa thấy ai gõ" cho từ chưa ai gõ).
- **Số liệu**: cột số căn phải, `tabular-nums`, để không nhảy khi cập nhật.

## Chữ trên giao diện

Tham khảo cách AIKTP viết: câu ngắn, nói việc người dùng làm hoặc nhận được. Quy tắc:

- Chỉ tiếng Việt. Bỏ "Topic Cluster", "Quick Wins", "Long-tail", "Clusters", "Comm"; dùng "cụm", "từ dài", "ý định".
- Không tính từ khen ("sạch", "nổi bật", "tiềm năng cao", "tối ưu"). Thay bằng số và việc: "11 từ đã gom vào 4 cụm".
- Mỗi chú thích tối đa một câu. Không lặp lại tiêu đề trong chú thích.
- Không gạch ngang dài, không "không chỉ… mà còn", không câu kết tóm ý.
- Nút là động từ: "Viết bài", "Sửa", "Bỏ chọn".

Duyệt lại toàn bộ chữ ở hai màn (tiêu đề, chú thích, trạng thái rỗng, thông báo) theo quy tắc này.

## Quét lỗi bố cục

Sau khi làm, chạy một script trong trình duyệt ở 4 bề rộng (768, 1024, 1280, 1536) trên `/research/<id>` (có chọn từ) và `/writing/<id>` (bản nháp có lỗi), báo: phần tử tràn ngang (`scrollWidth > clientWidth`), hàng nút có nút rớt dòng (các nút cùng hàng flex có `offsetTop` khác nhau), vùng cuộn lồng (phần tử có `overflow-y: auto|scroll` và cao hơn nội dung nằm trong trang đang cuộn), chữ bị cắt không có tên đủ. Mọi mục script báo phải hết, hoặc ghi lý do giữ.

## Ràng buộc

- Next.js App Router, Tailwind, các lớp UI sẵn có trong `apps/web/src/app/_components/ui` và `globals.css`. Không thêm dependency.
- Giữ nguyên test hiện có của `_utils`; logic mới thuần (ví dụ tính trạng thái bước) có test vitest.
- `tsc`, `eslint`, `vitest` của web sạch.

## Để lại cho người làm

- Chi tiết màu, bóng, bo góc: theo bộ màu sẵn có của tool, gần AIKTP (nền xám rất nhạt, khối trắng, viền mảnh).
- Cách tách component (ví dụ `article-bar.tsx`, `google-preview.tsx`, `stat-tiles.tsx`).
- Kiểu xem trước Google cho title/meta.
