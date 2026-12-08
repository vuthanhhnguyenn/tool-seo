# Viết bài dùng tài liệu sản phẩm nội bộ thay catalog

Ngày 2026-12-08. Bổ sung cho `2026-12-08-writing-architecture-v2-design.md` (chưa code). Chỗ nào hai bản khác nhau thì theo bản này.

## Vì sao

Công ty có tài liệu đào tạo về sản phẩm (sóng carton, kiểu nắp, công nghệ in, quy cách băng dính, màng PE, xốp, túi giấy, câu khách hay hỏi). Người dùng muốn bài viết dựa vào đó thay cho catalog crawl từ web.

## Mục tiêu

- Khi lập dàn ý và viết bài, AI tham khảo kiến thức sản phẩm lấy từ tài liệu nội bộ.
- Thông tin nội bộ nhạy cảm không bao giờ tới AI.

**Không làm:** tool tự đọc pptx, docx hay thư mục chung; màn hình upload; đổi nghiên cứu từ khóa và đối thủ (vẫn dùng catalog).

**Thất bại dù chạy được:** bài có giá hay điều khoản bán hàng lấy từ tài liệu; AI viết thông số chép sai từ tài liệu mà không ai kiểm được.

## Ràng buộc

- Không đưa vào bài, và vì vậy không đưa vào bản sạch: giá, chiết khấu, đặt cọc, phí khuôn và bản in, phí ship, số lượng đặt tối thiểu, dung sai số lượng, số tài khoản, số điện thoại, địa chỉ, tên người, link nội bộ, quy trình và mẹo bán hàng, nội quy công ty.
- File gốc và bản sạch không commit lên Git.
- Bản sạch được gửi cho nhà cung cấp AI (OpenCode Go) khi viết, giống catalog hiện nay.

## Các cách đã cân nhắc

1. **Chắt lọc một lần thành tài liệu sạch (người dùng chọn).** Nhạy cảm không tới AI, ít code, đọc được thông số trong ảnh. Đổi tài liệu thì phải chắt lọc lại.
2. **Tool tự đọc thư mục và AI tự lọc.** Thêm tài liệu không tốn công, nhưng làm lâu, không đọc được ảnh nếu không làm thêm, file gốc vẫn phải gửi cho AI, lọc sót thì lọt vào bài.
3. **Đưa nguyên file kèm lời dặn.** Loại vì rủi ro lộ.

## Thiết kế

### Bản sạch

- Thư mục `apps/writer/data/knowledge/` (đã nằm trong `.gitignore`). Máy khác muốn chạy thì chép tay.
- Mỗi nhóm một file markdown: hộp carton, in ấn, băng dính, màng PE, xốp (nổ, foam), khay, túi giấy.
- Dòng đầu mỗi file: `Từ khóa: hộp carton, thùng carton, ...` dùng để chọn file cho bài.
- Nội dung: kiến thức và quy cách sản phẩm; câu khách hay hỏi kèm phần giải thích kỹ thuật.
- Dữ kiện đọc từ ảnh ghi `(từ ảnh)`. Chỗ tài liệu tự mâu thuẫn hoặc khó hiểu ghi `(cần kiểm: ...)`, người dùng sửa hoặc xóa.
- Người dùng đọc duyệt các file trước khi chúng được dùng để viết.

### Writer

- Thay phần "catalog tham khảo" của v2: chọn các file có ít nhất một cụm ở dòng `Từ khóa:` nằm trong từ khóa chính hoặc phụ của bài (so không dấu, không phân biệt hoa thường).
- Nội dung các file được chọn đi vào chỗ v2 dành cho catalog: brief, phần chung khi viết, và `catalogText` gửi cho rule (số có trong tài liệu thì không bị tô vàng).
- Không file nào khớp, hoặc không có thư mục: AI chỉ viết kiến thức chung; hiện dòng trạng thái "Chưa có tài liệu sản phẩm cho từ khóa này".
- Writer không đọc `be.products` nữa. Ô chọn nhóm sản phẩm khi tạo bài giữ nguyên.
- Thẻ Brief trên web hiện tên các file tham khảo thay cho danh sách sản phẩm.

Chính sách dữ kiện 3 mức của v2 giữ nguyên: giá, cam kết, chuyện riêng của Hupuna chỉ lấy từ ô "Thông tin của Hupuna cho bài này".

## Kiểm tra

- pytest: chọn đúng file theo từ khóa; không khớp và không có thư mục thì vẫn viết được; writer không gọi catalog.
- Trước khi giao bản sạch: tìm trong các file không còn số tiền, số điện thoại, số tài khoản.

## Để người làm tự quyết

Tên file, độ dài mỗi file (ngắn gọn), cách cắt khi các file khớp quá dài.
