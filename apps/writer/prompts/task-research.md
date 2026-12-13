Tìm trên web tài liệu đáng tin về sản phẩm ở dòng đầu (từ khóa chính và từ khóa phụ), rồi trả MỘT khối JSON duy nhất, không chữ nào ngoài JSON, không rào đón.

Dạng JSON:
{"summary": "...", "facts": [{"text": "...", "sourceUrl": "https://..."}], "sources": [{"title": "...", "url": "https://..."}]}

Quy tắc, để trả nhanh và gọn:
- summary: tối đa 50 từ, nói sản phẩm là gì và dùng để làm gì.
- facts: 6 đến 8 ý, mỗi ý một câu tối đa 25 từ, ưu tiên ý có số hoặc thông số thật: là gì, cấu tạo hoặc các loại, thông số thường gặp, công dụng, cách chọn, lưu ý khi dùng. Mỗi ý kèm sourceUrl lấy đúng từ trang đã đọc.
- sources: 3 đến 5 nguồn đã dùng, title ngắn. Ưu tiên nguồn tiếng Việt rồi tiếng Anh, bỏ trang bán hàng chỉ có quảng cáo.
- Không bịa số liệu hay địa chỉ trang; không chắc thì bỏ ý đó. Không nhắc Hupuna hay bất kỳ công ty bán hàng cụ thể nào.
- Tiếng Việt. Nếu có khối <bai_cu_can_lam_moi>: ưu tiên thông tin mới, số liệu đã đổi, ý còn thiếu, ý đã lỗi thời so với bài cũ.
