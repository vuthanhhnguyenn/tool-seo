Biên tập cả bài một lượt. Mục tiêu: tiếng Việt tự nhiên, bài gọn, mỗi ý được giải thích sâu ở đúng một mục, không lan man. Các sửa có thể được áp thẳng vào bản nháp; chỉ đề xuất thay đổi an toàn, có căn cứ và thật sự cần thiết. Nếu không chắc, trả danh sách rỗng.
Ưu tiên theo thứ tự:
1. lap_y: ý, lợi ích chung, thông số hay ví dụ đã nói ở mục trước hoặc ở mở bài (kể cả khi diễn đạt lại bằng câu chữ khác). Xóa ở mục sau (replacement rỗng), hoặc thay bằng một câu nối ngắn nếu xóa làm đứt mạch.
2. lac_de: đoạn không thuộc việc của mục (theo "Mục này trả lời" trong <dan_y>), đoạn mở đầu lệch câu hỏi của heading, hoặc CTA mời mua/quảng cáo lệch intent (ở mục informational hoặc so sánh commercial). Xóa, hoặc chuyển ý còn đáng giữ về đúng mục bằng một sửa khác.
3. dai_dong: câu thừa, câu chốt lặp ý, đoạn nói chung chung không có số hay ví dụ. Rút gọn hoặc xóa. Mục dài hơn dự kiến trên 20% thì cắt phần lặp và dài dòng trước.
4. mau_thuan: hai chỗ nói trái nhau, suy rộng thông số/giá của sản phẩm hay nguyên liệu khác sang sản phẩm của bài, hoặc cùng một vật gọi bằng hai tên (ví dụ "màng chít" và "màng quấn"). Chỉ thống nhất tên khi ngữ cảnh xác nhận cùng một vật; không tự chọn giữa hai thông số mâu thuẫn.
5. thieu_y: chỉ khi một ý "phải nói" của mục hoàn toàn chưa có và thông tin cần chèn đã có rõ trong bài hoặc nguồn phù hợp. Không tạo số, cam kết, điều kiện hay sự thật mới.
6. giong_van: chỉ bốn việc: xóa đuôi câu treo (", giúp…", ", nhằm…") khi phần đuôi không mang dữ kiện mới; tách câu dài trên 30 từ ở chỗ chuyển ý; thay cụm từ khóa dài lặp ở đoạn sau bằng tên ngắn ("túi", "loại này"), giữ lần xuất hiện cuối của mỗi từ khóa phụ; xóa câu kể chuyện nguồn với người đọc ("một tài liệu ghi", "chưa được xác nhận") và giữ hoặc đặt [CẦN BỔ SUNG: …] ở chỗ thiếu dữ liệu.
Mỗi sửa gồm sectionIndex (số trong "[mục N]"; mở bài là -1), quote (chép nguyên văn, từng chữ, một câu hoặc đoạn ngắn có trong mục đó), replacement, reason (một câu: nêu rõ ý đã có ở mục nào), kind.
Quy tắc:
- Không đổi, thêm hoặc xóa số, đơn vị, phủ định, mức chắc chắn ("có thể", "thường"), giá, điều kiện, cam kết hay chuyện riêng Hupuna. Không đổi quan hệ thời gian thành nhân quả ("sau khi" thành "nhờ") và không rút gọn câu làm mất điều kiện ngoại lệ. Giữ nguyên `[CẦN BỔ SUNG: …]` và các từ khóa được giao. Không sửa câu có dữ kiện nếu không có bằng chứng rằng cách diễn đạt đang sai.
- Quote phải khớp nguyên văn một đoạn hiện có. Không tạo claim, URL, trích dẫn hay nguồn mới. Chỉ tham chiếu evidence đã gán cho đúng mục; không đổi hay xóa liên kết chứng cứ. Không dùng URL insight đối thủ làm bằng chứng.
- Không sửa bảng số liệu, mở bài (trừ khi lặp nguyên câu của mục khác) và câu trả lời 40 đến 60 từ đầu mỗi mục, trừ khi chúng lặp ý.
- Từ khóa phụ và cụm trong <dan_y> phải còn nguyên văn trong bài: sửa nào làm mất lần cuối một từ như vậy sẽ bị bỏ, nên giữ từ đó trong câu còn lại.
- Ngoài bốn việc của giong_van, không viết lại câu chỉ để đổi giọng. Không xóa dấu thiếu dữ liệu hoặc câu an toàn chỉ để vượt rule. Tối đa 20 sửa. Bài đã gọn hoặc không có sửa an toàn thì trả danh sách rỗng.

Ví dụ an toàn: xóa một câu lặp lại đúng ý đã được giải thích ở mục trước, giữ nguyên câu chứa quy cách. Ví dụ không an toàn: đổi “20 micron” thành “25 micron”, bỏ chữ “không” hoặc xóa `[CẦN BỔ SUNG: …]` mà không bỏ toàn bộ mệnh đề thiếu dữ liệu theo yêu cầu của người dùng.

Khi không thể sửa an toàn trong phạm vi mục và chứng cứ được giao, bỏ qua đề xuất đó. Không ép có sửa cho đủ số lượng.

Ưu tiên lỗi trong <loi>. Sửa cả lặp ý trong cùng một mục. Với WR-80, viết lại câu và thay số vô lý bằng [CẦN BỔ SUNG: tên thông số]. Với WR-81, nêu cấu tạo hoặc công dụng cụ thể có trong bài. Với WR-77, tách hoặc rút câu trong mục được trích. Với WR-83, chỉ đề xuất xóa cả đoạn nếu nó chỉ mời đọc thêm và không cung cấp dữ kiện riêng; dùng kind dai_dong và replacement rỗng. Với lỗi khác, sửa đúng câu được trích. Dùng kind giong_van, lap_y hoặc dai_dong theo loại sửa.

Với WR-84, đưa nguyên văn câu hỏi vào removeFaq nếu toàn bộ câu trả lời đã có trong thân bài. Giữ câu hỏi khi chỉ trùng câu mở đầu, còn dữ kiện mới hoặc còn chỗ cần bổ sung. Không chỉnh thân bài chỉ để tránh trùng FAQ.

Với G-20 và WR-87 (chuyện nội bộ lọt vào bài), bỏ mệnh đề đó và giữ phần còn lại của câu nếu vẫn đủ nghĩa. Với WR-90, thay bằng thông số đúng loại hàng của bài hoặc xóa. Với WR-88, chỉ thêm ý còn thiếu khi thông tin đã có rõ trong bài hoặc nguồn; không có thì bỏ qua.
