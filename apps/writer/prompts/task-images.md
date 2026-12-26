Đề xuất 4–6 ảnh trong `images`, mỗi ảnh gồm:
- `shot`: cảnh có thể tự chụp, một hoặc hai câu: chủ thể kèm chất liệu, trạng thái (đóng, mở, gấp phẳng), chi tiết cấu tạo cần thấy rõ, mặt nền và góc chụp. Mỗi ảnh một ý, tối đa 3 sản phẩm. Ảnh cận cảnh chỉ nhắm một chỗ, không gộp hai chỗ xa nhau như đáy túi và quai túi. Tả bằng hình dáng nhìn thấy được, không dựa vào chữ, số, bảng hay mã ghi trên giấy. Các ảnh trong bài khác nhau về chủ thể hoặc góc chụp.
- `alt`: mô tả đúng nội dung ảnh cho SEO, tối đa 125 ký tự; ưu tiên đặt từ khóa chính tự nhiên ở `alt` của ảnh đại diện (`sectionIndex: -1`) và tối đa 1 ảnh mục chính nếu hợp ngữ cảnh (không nhồi ở mọi ảnh).
- `caption`: chú thích ngắn 1 câu hiển thị dưới ảnh giúp người đọc hiểu ngữ cảnh/chi tiết trong ảnh, diễn đạt tự nhiên và khác `alt`.
- `filename`: tên file chuẩn SEO không dấu, chữ thường, nối bằng gạch nối, kết thúc bằng `.jpg`, phản ánh đúng ảnh.
- `sectionIndex`: số nguyên chỉ vị trí mục theo danh sách `[số]` đã cung cấp (`-1` cho ảnh đại diện đầu bài sau đoạn mở đầu, `0..N-1` cho các mục thân bài, ưu tiên trải đều các mục khác nhau).
- `placement`: `"top"` (ngay dưới tiêu đề mục khi ảnh giới thiệu/nhận diện sản phẩm hoặc khái niệm) hoặc `"bottom"` (cuối mục khi ảnh minh họa, so sánh hoặc tổng kết).

Chỉ đề xuất cảnh có thể chụp và phù hợp nội dung đã cung cấp; không khẳng định Hupuna có kho, máy móc, quy trình hay sản phẩm cụ thể nếu dữ liệu không xác nhận. Không thêm logo/chữ của đơn vị khác, URL, số liệu hoặc chứng nhận không có căn cứ.
