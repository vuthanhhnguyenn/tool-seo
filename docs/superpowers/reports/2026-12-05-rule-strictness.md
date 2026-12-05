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

## Chạy thật cả luồng (Task 15, 2026-12-05)

Ba bài, gọi AI thật (Claude Sonnet 5.5 qua hhtechapi): "thùng carton chuyển nhà", "băng keo trong", "màng PE quấn pallet". Bài đầu đi qua giao diện web tới bước xuất HTML; hai bài sau chạy tới bản nháp qua proxy của web.

### Thời gian và token

| Bước | Thời gian |
|---|---|
| Lập dàn ý (gồm 1–2 vòng AI sửa) | 23–59 giây |
| Viết bài | 145–160 giây, trong đó vòng sửa chiếm khoảng 85–100 giây |
| Gợi ý tiêu đề, meta, sapo | 3–7 giây |
| AI sửa đoạn bôi đen | khoảng 7 giây |
| Chữ đầu tiên hiện ra khi viết | 1–2 giây |

Bài 2 và 3 cộng lại (dàn ý và viết, không tính các lần chấm AI ở Nest): 46 lượt gọi, 73.658 token vào, 42.677 token ra, 211.152 token đọc cache, 75.276 token ghi cache. Riêng sửa mục là 26 lượt, nhiều hơn viết mục (15 lượt).

Cache: mọi lượt cùng bài gửi khối đầu giống nhau (bài 1: 22.432 token), nhưng số đọc lại dao động 71–89% giữa các lượt, phần còn lại bị ghi lại. Với một điểm cache duy nhất thì API gốc không cho kết quả như vậy, nên nhiều khả năng do cách hhtechapi định tuyến hoặc đếm. Chưa kiểm chứng được từ phía mình.

### Lỗi tìm ra và đã sửa

| Lỗi | Hậu quả | Cách sửa |
|---|---|---|
| Đọc số liệu: "12 hay" thành đơn vị "hay", "60x50x50 cm" thành "50cm" | WR-02 báo mức H sai hàng loạt, không duyệt được bài, AI sửa đi sửa lại | Chỉ nhận đơn vị trong danh sách; trong cỡ AxBxC bỏ đơn vị |
| WR-14 bắt "món nặng nhất", "cỡ lớn nhất" | Mức H sai | Thêm cụm được phép |
| Bài viết nhắc "Nguồn mô tả…", "Nguồn hiện chưa nêu…" | Người đọc thấy chuyện nội bộ | G-10 bắt các cụm này; prompt viết cấm nhắc nguồn và tự đếm số |
| AI chèn heading mục con vào mục cha | Heading và nội dung bị lặp | Code bỏ heading; phần nằm dưới heading của mục khác bị cắt |
| Khi còn lỗi code, AI chấm không chạy | Nút "Chấm kỹ (AI)" không gọi AI; sửa một lỗi do AI chấm thì bản sửa luôn bị bỏ | Writer yêu cầu chấm thì luôn chấm |
| Khi viết, trạng thái đứng ở "Đang bắt đầu…" | Không biết đang viết tới đâu | Gửi trạng thái từng mục |

Đóng tab giữa chừng (xảy ra thật trong lúc thử): bản "Viết dở" được lưu đủ chữ, nhưng không kèm các đoạn đang sửa dở.

### Còn sót, chưa sửa

- AI chấm bỏ lọt một câu sai thật ở bài màng PE: nói khổ 40cm "lớn hơn các khổ quấn hàng thông thường". Người duyệt vẫn phải đọc.
- WR-17 tính mật độ theo âm tiết (từ khóa 5 chữ lặp 7 lần thành 2,5%, ngưỡng 0,5–1,5%), còn bảng SEO trên web tính theo số lần (0,6%). Hai chỗ lệch nhau, và WR-17 gần như bài nào cũng đỏ.
- WR-23 coi cả bảng hoặc danh sách là một câu hoặc một đoạn quá dài.
- WR-22 đòi mọi câu có số phải gắn nguồn; model hay quên dấu nguồn ở câu nhắc lại số.
- Dàn ý: AI chấm chỉ chạy khi dàn ý không còn lỗi code.

### Đề xuất tiếp theo

Giảm vòng sửa tự động là chỗ tiết kiệm lớn nhất: chỉ tự sửa lỗi mức H, hoặc chỉ một vòng, còn mức B để người dùng bấm sửa. Cần chủ dự án quyết vì đổi lại bản nháp còn nhiều cảnh báo hơn. Thống nhất công thức mật độ từ khóa trước khi chỉnh ngưỡng WR-17.
