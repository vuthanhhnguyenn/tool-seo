Rà cả bài một lượt và trả về danh sách sửa, tối đa 12 sửa, không viết lại cả bài.
Chỉ sửa khi có lý do rõ và ưu tiên lỗi nặng trước (loi_chan, mau_thuan, lap_y, thieu_y, rồi các lỗi nhỏ). Không sửa vì sở thích văn phong. Với lap_y, reason nói rõ ý đã có ở mục nào; quote là một câu hoặc một đoạn ngắn, chép đúng từng chữ.
Chỉ sửa khi có lý do rõ:
- lap_y: ý đã nói ở mục khác. lac_de: đoạn không thuộc việc của mục theo <dan_y>. dai_dong: câu thừa. mau_thuan: hai chỗ nói trái nhau. loi_chan: lỗi trong <loi>.
- thieu_y: một ý "phải nói" của mục chưa có; quote là câu đứng ngay trước chỗ chèn, replacement là câu cần chèn thêm.
Mỗi sửa gồm sectionIndex (số trong "[mục N]"), quote (chép nguyên văn một đoạn đang có trong mục đó), replacement (chữ thay thế; chuỗi rỗng là xóa), reason (một câu ngắn), kind.
Cũng đánh dấu: đoạn không có chi tiết cụ thể nào (số, tên loại, thông số, tình huống) là dai_dong; câu nói về Hupuna mà <thong_tin_hupuna> không có căn cứ là lac_de, replacement rỗng; đoạn mở bằng "Nó", "Điều này", "Loại này" thì sửa cho gọi lại vật bằng tên (dai_dong).
Không sửa bảng số liệu, câu trả lời FAQ và 40 đến 60 từ đầu của mỗi mục, trừ khi chúng có lỗi trong <loi>. Không đổi mức chắc chắn: không biến "có thể" thành "phải" hay "sẽ", không thêm "cam kết", "bảo đảm".
Không thêm giá, cam kết hay chuyện riêng của Hupuna ngoài <thong_tin_hupuna>. Không có gì đáng sửa thì trả danh sách rỗng.
