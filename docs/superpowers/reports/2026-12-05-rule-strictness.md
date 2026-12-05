# Đo độ chặt của các rule do AI chấm (2026-12-05)

## Kết luận

30 rule có mẫu đo đều đạt từ 90% trở lên khi chấm bằng Claude Sonnet 5.5; 28 rule đạt 100%. Chưa đo được WR-51.

## Cách đo

- Mỗi rule có 10 mẫu viết tay về thùng carton, băng keo, màng PE, xốp nổ: 5 mẫu vi phạm, 5 mẫu sạch. Điểm là số mẫu judge phán đúng.
- Lệnh: `npm run judge:eval -w @seo/api` (gọi AI thật).

## Ba nguyên nhân làm điểm thấp

1. **Model yếu.** Haiku hay liệt kê một đoạn rồi tự kết luận "không vi phạm", code vẫn tính là lỗi. Đã chuyển judge sang Sonnet 5.5 (`CLAUDE_MODEL_JUDGE`) và thêm trường `violates` để loại các mục đó.
2. **Câu mô tả rule mơ hồ.** Đã thêm giới hạn và ví dụ cho các rule yếu.
3. **Lỗi trong code.** Lỗi nào được judge trích dẫn quá 20 từ thì bị vứt hẳn, nên các câu vi phạm dài lọt qua. Giờ code cắt trích dẫn còn 20 từ đầu và giữ lại lỗi.

## Bảng kết quả

"Haiku" đo trước khi sửa. "Sonnet lần 1" đo sau khi đổi model và sửa câu rule. "Cuối" đo sau khi sửa lỗi trích dẫn dài (chỉ đo lại các rule còn sót; rule khác giữ điểm lần 1).

| Rule | Mức | Haiku | Sonnet lần 1 | Cuối | Thay đổi |
|---|---|---|---|---|---|
| G-04 | B | 100% | 100% | 100% | — |
| G-17 | B | 100% | 100% | 100% | — |
| OL-02 | B | 60% | 100% | 100% | sửa câu rule; sửa 2 mẫu viết sai |
| OL-05 | B | 80% | 100% | 100% | sửa câu rule |
| OL-06 | B | 80% | 100% | 100% | sửa câu rule |
| OL-09 | B | 100% | 100% | 100% | — |
| OL-11 | B | 70% | 100% | 100% | sửa câu rule |
| OL-12 | B | 100% | 100% | 100% | — |
| OL-18 | B | 50% | 100% | 100% | sửa câu rule |
| OL-22 | B | 90% | 100% | 100% | — |
| WR-07 | B | 90% | 80% | 90% | sửa lỗi trích dẫn dài |
| WR-10 | B | 90% | 80% | 100% | sửa lỗi trích dẫn dài |
| WR-11 | B | 80% | 100% | 100% | sửa câu rule |
| WR-12 | B | — | 100% | 100% | — |
| WR-15 | B | 100% | 90% | 100% | sửa lỗi trích dẫn dài |
| WR-21 | H | 60% | 60% | 100% | sửa câu rule; sửa lỗi trích dẫn dài |
| WR-22 | B | 100% | 90% | 100% | sửa lỗi trích dẫn dài |
| WR-23 | B | 100% | 70% | 100% | sửa lỗi trích dẫn dài |
| WR-26 | B | 100% | 100% | 100% | — |
| WR-28 | B | 80% | 80% | 100% | sửa câu rule; sửa lỗi trích dẫn dài |
| WR-32 | B | 80% | 90% | 100% | sửa câu rule; sửa lỗi trích dẫn dài |
| WR-36 | B | — | 100% | 100% | — |
| WR-37 | B | 100% | 100% | 100% | — |
| WR-38 | B | 70% | 80% | 90% | sửa câu rule; sửa lỗi trích dẫn dài |
| WR-40 | B | 60% | 80% | 100% | sửa câu rule; sửa lỗi trích dẫn dài |
| WR-42 | B | — | 100% | 100% | — |
| WR-43 | B | 80% | 90% | 100% | trả về mức B (trước bị hạ W) |
| WR-44 | B | — | 100% | 100% | — |
| WR-46 | B | 80% | 50% | 100% | sửa câu rule; sửa lỗi trích dẫn dài |
| WR-47 | B | 100% | 60% | 100% | sửa lỗi trích dẫn dài |

## Giới hạn của phép đo

- Mỗi rule chỉ có 10 mẫu, nên một mẫu sai đã là 10 điểm phần trăm. Điểm 90% và 100% chưa khác nhau đáng kể.
- Mẫu do AI soạn theo đúng câu chữ của rule, và một số câu rule được sửa sau khi xem mẫu sai. Điểm trên bài thật có thể thấp hơn.
- Phép đo chấm từng rule một. Khi chạy thật, một lần gọi chấm cả nhóm rule cùng lúc. Cần kiểm lại trên bài thật (Task 15).
- WR-51 (giọng văn theo bài mẫu) chưa đo vì chưa chọn bài mẫu.
- Sonnet đắt hơn Haiku cho mỗi lần chấm.
