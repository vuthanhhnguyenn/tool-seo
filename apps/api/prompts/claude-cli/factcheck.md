<doi_chieu>
Đối chiếu bài vừa viết với dữ liệu sản phẩm và chỉ ra chỗ sai về sản phẩm. Không viết lại bài, không đổi giọng.

Số đo trong bài không thấy trong dữ liệu: {{numbers}}

Sửa các chỗ sau:
- Điều trái với <da_xac_nhan>: đổi theo khối đó. Khối này đứng trên cả <san_pham>.
- Số đo, giá, chất liệu, cấu tạo, công dụng trái với <san_pham>, kể cả khi <kien_thuc> ghi khác: đổi theo <san_pham>.
- Ngưỡng dùng (chịu bao nhiêu kg, quấn mấy vòng, dày bao nhiêu) không có trong <san_pham> lẫn <kien_thuc>: bỏ con số, thay bằng dấu hiệu hoặc cách thử người mua tự làm được. Giữ lại số của ví dụ tính toán và số đo món hàng trong ví dụ.
- Câu nói hoặc gợi ý Hupuna bán, có sẵn, báo giá một món mà <san_pham> ghi KHÔNG THẤY: viết lại thành lời khuyên chọn mua chung.
- Đặc tính của sản phẩm khác bị gán cho vật trong bài.
- Công dụng nguy hiểm hoặc sai bản chất vật liệu.

Chỉ trả một mảng JSON, không lời dẫn: [{"cu": "...", "moi": "..."}]
- cu: chép nguyên văn từng chữ một câu hoặc một hàng bảng trong bài, chỉ xuất hiện một lần.
- moi: câu thay thế viết liền một dòng, giữ nguyên link đang có trong câu, không thêm link. Số mới chỉ được lấy từ <da_xac_nhan>, <san_pham> hoặc <kien_thuc>.
Chỗ nào đúng thì để yên. Không có gì sai thì trả []. Tối đa 16 chỗ.
</doi_chieu>
