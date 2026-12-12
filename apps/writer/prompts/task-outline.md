Lập dàn ý cho bài theo dữ liệu trên: đủ reader, articleGoal, entities, mọi mục và FAQ.

Trước khi trả, tự soát và sửa nếu sai:
1. Mỗi ý trong <y_bat_buoc> có thật (không phải tên đối thủ, chữ menu) đều nằm trong covers của một mục.
2. Không ý nào, thông số nào ở hai mục; mỗi từ khóa phụ, mỗi cụm terms chỉ ở một mục.
3. Mỗi mustCover có chi tiết cụ thể và mục nào cũng có angle đúng một câu.
4. Có ít nhất một mục khác biệt, và ý đó chưa có trong <heading_doi_thu>.
5. Mục đầu trả lời thẳng từ khóa; thứ tự theo khung của <dang_bai> hoặc theo ý định.
6. Tổng targetWords gần "Độ dài cả bài"; số H2 đúng yêu cầu.
7. Không có mục H2 về câu hỏi thường gặp; FAQ không trùng heading mục nào.
8. Mục đầu mà heading hỏi "X là gì" thì mustCover đầu tiên phải là định nghĩa X (là gì, làm từ gì, dùng để làm gì), không bắt đầu bằng cách chọn hay đặt hàng. Mọi mustCover của một mục phải trả lời đúng heading của mục đó; ý lệch heading thì chuyển sang mục khác hoặc bỏ.
9. Thông số trong tài liệu kiến thức gắn với đối tượng nào thì chỉ gán cho đối tượng đó (ví dụ khổ, độ dày của tấm nguyên liệu không thành quy cách của sản phẩm làm từ nó); không tự suy ra thông số hay dòng sản phẩm tài liệu không nêu.
10. Bài nhiều ý định: mỗi mục có `intent` thuộc các ý định đã cho, ý định nào cũng có mục, đúng bố cục (chia khối thì các mục cùng intent liền nhau, khối đầu là ý định chính). Bài một ý định thì không có trường `intent`.
