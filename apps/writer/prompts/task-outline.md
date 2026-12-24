Lập dàn ý cho bài theo dữ liệu trên: titles (Title SEO), h1 (tiêu đề đầu bài viết, cùng ý nhưng diễn đạt khác Title SEO), reader, articleGoal, entities, sections và FAQ. Được lập dàn ý khi thiếu nguồn hoặc không có fact phù hợp; không bù bằng dữ kiện tự suy ra.

Giữ nguyên văn mọi heading người dùng đã sửa hoặc đánh dấu bắt buộc giữ (G-07). Chỉ đưa cam kết, chính sách hay thông tin riêng Hupuna khi <thong_tin_hupuna> hỗ trợ (G-01); bỏ tên và lời quảng cáo của đối thủ khỏi dàn ý (G-09). Mỗi `sourceIds` chỉ gồm ID trong snapshot chứng cứ được phép và hỗ trợ đúng mục; không có chứng cứ phù hợp thì dùng `sourceIds: []`. Rule engine của Nest vẫn là bước kiểm tra độc lập.

Trước khi trả, tự soát và sửa nếu sai:
1. Mỗi ý trong <y_bat_buoc> có thật (không phải tên đối thủ, chữ menu) đều nằm trong covers của một mục.
2. Không ý nào, thông số nào ở hai mục; mỗi từ khóa phụ, mỗi cụm terms chỉ ở một mục.
3. Mỗi mustCover có chi tiết cụ thể và mục nào cũng có angle đúng một câu.
4. Chỉ đặt `differentiator: true` khi đầu vào thực sự có dữ liệu, quy cách, cách tính hoặc checklist hữu ích mà <heading_doi_thu> chưa nêu rõ; không ép có differentiator và không bịa trải nghiệm thực tế khi thiếu dữ liệu (thiếu thông tin riêng của Hupuna thì ghi rõ trong `needsData`).
5. Kiểm tra đúng "Kiểu trang": nếu là `Trang sản phẩm / Danh mục (product)` (hàng có sẵn), tuyệt đối KHÔNG mở đầu bằng H2 "X là gì?" và KHÔNG lặp khung bài blog kiến thức dài dòng — phải đẩy bảng kích thước/giá tham khảo có sẵn (hoặc quy cách nổi bật) lên đầu và gộp gọn phần cấu tạo + thông số kỹ thuật vào 1 H2 ngắn. Nếu là `Bài blog (blog)`, mục đầu trả lời thẳng câu hỏi của từ khóa và đi sâu phân tích/tư vấn theo <dang_bai>.
6. Tổng targetWords gần "Độ dài cả bài"; số H2 đúng yêu cầu.
7. Không có mục H2 về câu hỏi thường gặp; FAQ không trùng heading mục nào.
8. Mục đầu mà heading hỏi "X là gì" thì mustCover đầu tiên phải là định nghĩa X (là gì, làm từ gì, dùng để làm gì), không bắt đầu bằng cách chọn hay đặt hàng. Mọi mustCover của một mục phải trả lời đúng heading của mục đó; ý lệch heading thì chuyển sang mục khác hoặc bỏ.
9. Thông số trong tài liệu kiến thức gắn với đối tượng nào thì chỉ gán cho đối tượng đó (ví dụ khổ, độ dày của tấm nguyên liệu không thành quy cách của sản phẩm làm từ nó); không tự suy ra thông số hay dòng sản phẩm tài liệu không nêu.
10. Bài nhiều ý định: mỗi mục có `intent` thuộc các ý định đã cho, ý định nào cũng có mục, đúng bố cục (chia khối thì các mục cùng intent liền nhau, khối đầu là ý định chính). Bài một ý định thì không có trường `intent`.
11. Mỗi mục gắn `sourceIds` bằng danh sách ID chứng cứ xuất hiện rõ trong <snapshot_chung_cu_duoc_phep> (hoặc snapshot evidence tương đương được cấp rõ ràng), và chỉ khi đoạn trích hỗ trợ nội dung mục. Chỉ dùng ID có sẵn; không dùng URL/insight đối thủ làm chứng cứ. Không có chứng cứ phù hợp thì dùng `sourceIds: []`. Không tự tạo thêm record hay URL.
12. Dữ kiện mâu thuẫn: không chọn một con số. Giữ hai phát biểu riêng với nguồn phù hợp hoặc bỏ chi tiết đó khỏi dàn ý và ghi nhu cầu kiểm tra trong needsData.
13. Mục cũ có `sourceIds` thiếu được xem như danh sách rỗng; không tự đoán ID. Khi facts thiếu hoặc yếu, vẫn lập cấu trúc đáp ứng nhu cầu người đọc nhưng không khẳng định chi tiết chưa được chứng minh.
14. Đọc lại riêng danh sách heading như đọc mục lục một bài trên website Hupuna: heading nào trống không (thiếu tên sản phẩm hay đối tượng), là câu khẳng định dài, câu kể gắn dấu hỏi, hoặc ghép hai chủ đề không liên quan thì viết lại theo <muc>, trừ heading người dùng đã sửa.
15. Kiểm cấu trúc H2/H3, trừ khi dữ liệu ghi "không dùng H3" hoặc cả bài dưới 700 từ: phải có 1–3 H2 được tách thành 2–4 H3. Trong `sections`, mỗi H3 là một phần tử riêng có `level: 3`, đứng ngay sau H2 cha (`level: 2`), không gộp các nhóm vào mustCover của H2. Chưa có H3 nào thì chọn mục liệt kê loại, khổ, kích thước, chất liệu hoặc trường hợp dùng rồi tách ra; mục chỉ một ý thì giữ nguyên. H2 cha 40–80 từ chỉ dùng khi có H3 ngay sau.
16. Khi có `lien_ket_du_kien`, đọc các trang đích có thật trên web Hupuna trước khi chia H2/H3: KHÔNG tách H2 đào sâu trùng chủ đề/intent với các trang đích nội bộ đã có (tránh ăn thịt từ khóa nội bộ); với từng trang phù hợp, chỉ nhắc ngắn một ý dẫn tự nhiên trong `mustCover` rồi ghi mã trang vào `linkTargetIds` của đúng mục, mỗi mã dùng một lần. Bỏ qua trang lệch ý định hoặc sai quy cách. Không tự tạo URL hay `linkTargets`.

- Mỗi heading phải trả lời được bằng dữ liệu đang có. Nếu thiếu bảng kích thước, giá, địa chỉ hoặc dữ liệu mà heading hứa cung cấp, đổi sang câu hỏi trả lời được.
- Mục so sánh phải liệt kê trong mustCover ít nhất một tiêu chí đo được lấy từ tài liệu (loại sóng, độ dày, định lượng, tải trọng).
- Có dòng "Góc riêng của bài này" trong ghi chú thì mục đầu, thứ tự mục, tiêu đề và ví dụ đều phải theo góc đó; đọc danh sách heading mà không nhận ra góc riêng thì lập lại.
- Chọn khung theo ý định và dữ liệu của bài này. Tránh lặp thứ tự khung của các bài gần đây đã gửi kèm.
