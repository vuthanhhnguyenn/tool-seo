# Bài mẫu chống tụt chất lượng

Mỗi file `.json` là một bài AI đã viết thật và có lỗi thật. `expected.json` ghi luật nào phải bắt được bao nhiêu lỗi, và luật nào không được báo nhầm. `golden.spec.ts` chạy mọi luật trên các bài này; bên writer, `tests/test_golden.py` kiểm bước dọn văn trên cùng các bài.

Khi gặp lỗi mới trong bài thật:

1. Lưu bài (draft, faq, links, outline) thành một file mới ở đây.
2. Ghi lỗi mong đợi vào `expected.json` và chạy test để thấy nó hỏng.
3. Sửa đúng gốc: câu lệnh gây lỗi, bước dọn văn, hoặc thêm luật. Cụm từ nội bộ mới thì thêm vào nhóm "Thuật ngữ nội bộ" trên trang Quy tắc, không cần sửa code.

Không hạ con số trong `expected.json` để test qua.
