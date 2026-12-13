# Màn viết bài: bố cục 3 cột, bài cuộn liền, cột điểm dính

Ngày: 2026-12-11. Người dùng duyệt bố cục và thứ tự đợt trong hội thoại.

## Vì sao

Màn viết bài (tab Bài viết của `/writing/[id]`) đang:

1. chỉ hiện một mục mỗi lần trong ô nhỏ, không đọc được cả bài liền mạch;
2. để lỗi và gợi ý trong ngăn kéo "Kiểm tra SEO" đè lên bài, xa chữ;
3. có 6 nút thao tác ngang hàng;
4. lệch số: ô "Lỗi chặn" đếm lỗi chưa cho qua, ngăn kéo đếm cả lỗi đã cho qua; bảng onpage chấm mật độ 0,5–2,5% trong khi rule WR-65 dùng 0,5–1,5%;
5. không cho thấy từ khóa nào đã dùng, còn thiếu;
6. phần đầu trang chiếm gần nửa màn hình.

## Học từ đâu

- Màn nghiên cứu #24 của tool: nội dung bên trái, cột phải có đồng hồ điểm (`ScoreGauge`) và checklist.
- Surfer / NeuronWriter: soạn ở giữa, cột phải dính có điểm, số từ, danh sách từ khóa đếm "đã dùng / cần".
- Google Docs / Notion: bài liền một trang, mục lục bên trái để nhảy.
- Grammarly: lỗi gạch chân trong câu, sửa tại chỗ.

## Bố cục chốt

- Trái: mục lục dính, bấm để cuộn tới phần đó (không còn ẩn các phần khác).
- Giữa: thẻ Google (title, meta, slug, H1), sapo, các mục, FAQ, tất cả hiện liền.
- Phải (màn ≥ 1280 px): thẻ "Điểm bài" dính gồm đồng hồ điểm onpage, số từ so với dự kiến, lỗi chặn, bảng onpage, bảng quy tắc. Màn nhỏ hơn: nút "Kiểm tra SEO" mở ngăn kéo như cũ.

## Các đợt

1. Bố cục 3 cột, bài cuộn liền, cột điểm dính thay 4 ô tổng quan và ngăn kéo (ở màn rộng), sửa chỗ lệch số.
2. Danh sách từ khóa có đếm, bấm để nhảy tới chỗ.
3. Tô lỗi trong câu, sửa tại chỗ. Có thể cần thư viện soạn thảo: hỏi trước khi thêm.
4. Gọn thanh thao tác và thẻ đầu, thử ở 768 px.

## Quyết định của người làm (đợt 1)

- Điểm trên đồng hồ = số mục onpage đạt / tổng × 100. Không bịa công thức trọng số. Màu: ≥ 80 xanh, ≥ 50 cam, dưới 50 đỏ.
- Rule WR-65 (0,5–1,5%) là chuẩn; bảng onpage đổi theo.
- Bảng quy tắc ghi số lỗi chặn chưa cho qua, lỗi đã cho qua vẫn liệt kê kèm nhãn.
- 4 ô tổng quan vẫn hiện ở tab Duyệt và xuất; ở tab Bài viết thì cột điểm thay chúng.
- Đang viết (AI chạy) thì không có cột điểm, giữ như cũ.

Không làm: đổi prompt, đổi rule, thêm thư viện.
