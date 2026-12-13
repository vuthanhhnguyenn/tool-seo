# Pipeline viết bài cách B và giao diện viết bài mới: thiết kế và kế hoạch

Ngày 2026-12-10. Trạng thái: **chờ duyệt**. Chưa viết code nào.

Nguồn tham khảo: ibangtam/skill-seo-co-ban (luật nội dung), sonlovinbot-team/seo-blog-writer-skill (viết theo cụm, biên tập ghép bài), khaizinam/seo-ai-agent và bGiaHuy/vietnamese-docs-style (gần như không lấy được gì), STORM (đã bỏ theo yêu cầu).

## 1. Vì sao làm

Bài #16 bị chấm lan man. Nguyên nhân gốc: mỗi mục được viết riêng, không biết mục khác viết gì, nên lặp ý (lõi phi, quấn tay/quấn máy lặp ở nhiều mục). Thêm luật chỉ bắt được lỗi sau khi viết xong. Màn viết bài cũng lệch phong cách so với hai màn nghiên cứu từ khóa và đối thủ: thẻ SEO, 13 mục onpage và danh sách luật dồn thành một cột dài, không thấy tiến độ cả bài.

## 2. Mục tiêu, không phải mục tiêu

Mục tiêu:
- Bài ít lặp ý, trả lời thẳng, đúng dạng bài theo trang kết quả.
- Người dùng nhìn một chỗ là biết bài đang ở bước nào, mục nào còn lỗi.
- Màn viết bài dùng cùng ngôn ngữ giao diện với hai màn kia (thẻ, thanh bước, bảng tổng quan, menu thao tác).

Không làm:
- Chọn tiêu đề trước dàn ý, vòng tự chấm 8 tiêu chí tự viết lại (cách C). Không thêm lần bấm nào cho người dùng.
- Ảnh AI, đăng WordPress, tra nguồn kiểu STORM.
- Đổi phía Nest ngoài phần rule mới và `format`/`bảng phủ`.

Thất bại dù chạy được: bài đọc đỡ lặp nhưng tốn thêm tiền gấp nhiều lần, hoặc người dùng không tìm thấy nút "Cho qua" / "Duyệt" như cũ.

## 3. Các cách đã cân nhắc (người dùng chọn B)

- A: chỉ sửa luật và prompt. Rẻ, nhưng không chữa gốc lặp ý.
- **B (chọn)**: đổi phần viết (theo cụm, biên tập sửa thẳng, bảng phủ chủ đề), giữ các bước khác.
- C: thêm chọn tiêu đề và vòng tự chấm. Bỏ vì thêm thao tác và chi phí khó đoán.

## 4. Thiết kế pipeline (đợt 1 và 2)

### Đợt 1: luật và dàn ý

Đã đối chiếu 5 repo với 70 rule hiện có (OL-01..25, WR-01..65). Hai ý trong bản nháp đầu **đã có sẵn**, bỏ khỏi đợt này: chặn từ tuyệt đối (title và thân bài, đã có ở `brief.rules.ts` và `surface.rules.ts`) và khung dàn ý theo kiểu trang (OL-21 và khối `<noi_dung>` của `planner.md`). Phần còn lại là những chỗ repo làm mà mình chưa có. Mức H chặn duyệt, W chỉ gợi ý.

**Dàn ý**

| # | Luật | Nguồn | Mức |
|---|---|---|---|
| D1 | Bảng phủ chủ đề: ý có ở ≥3/5 đối thủ gắn `bat_buoc`; ý người đọc cần mà 0/5 có gắn `khac_biet` (★); ý bắt buộc không mục nào phủ thì cảnh báo | ibangtam | W |
| D2 | Sapo 3 phần: trả lời thẳng câu H1 (40–60 từ, có từ khóa chính), vì sao tùy trường hợp, bài sẽ nói gì. Tổng 100–200 từ | ibangtam | W |
| D3 | H2 chia chính (~70%, trả lời điều H1 hứa) và phụ (~30%, bối cảnh, so sánh, trường hợp đặc biệt). Chính <60% là loãng, >85% là thiếu bối cảnh | ibangtam | W |
| D4 | Ưu tiên H3 dạng câu hỏi người dùng thật hỏi; khoảng 1/3 H2 chứa từ khóa chính hoặc từ phụ (đã có trần 2 H2 chứa từ khóa chính, giữ nguyên) | ibangtam | W |
| D5 | Mỗi mục có nhãn ghi chú: cần BẢNG, cần SỐ LIỆU, ★ khác biệt, trả lời ngay. Gộp với `format` hiện có thành một trường `needs` | ibangtam | gợi ý trong prompt |
| D6 | H1 không trùng nguyên văn Meta Title; H1 có "móc thật" (con số có trong bài, đối tượng cụ thể hoặc câu hỏi trực tiếp) | ibangtam | W |
| D7 | Meta description có ít nhất 2 thông tin cụ thể và không dùng câu sáo ("khám phá ngay", "tìm hiểu thêm") | ibangtam | W |
| D8 | Độ dài gợi ý lấy từ bài đối thủ: từ mức trung bình đến cao hơn bài dài nhất khoảng 10%; trang sản phẩm thường không quá 1.500 từ | ibangtam | W (nâng OL-16) |
| D9 | Kết bài và CTA theo giai đoạn người đọc: mới tìm hiểu thì mời đọc bài liên quan, đang so sánh thì mời xem bảng giá hoặc tư vấn, sắp mua thì nút liên hệ rõ | ibangtam | W |

**Bài viết**

| # | Luật | Nguồn | Mức |
|---|---|---|---|
| B1 | **Mỗi H2** mở bằng câu trả lời thẳng 40–60 từ (OL hiện chỉ yêu cầu ở mục đầu) | ibangtam | W |
| B2 | Mỗi đoạn đọc riêng vẫn hiểu: không mở đoạn bằng "Nó", "Điều này", "Loại này", "Cách này"; nhắc lại chủ thể bằng tên | ibangtam | W |
| B3 | "Đoạn bọc gió": đoạn dài mà không có số, tên riêng, thông số hay ví dụ nào thì cảnh báo | ibangtam | W |
| B4 | Câu trả lời FAQ dài 40–80 từ | ibangtam | W |
| B5 | Bảng: ô nào không có dữ kiện thì bỏ dòng hoặc cột đó, không rải `[CẦN BỔ SUNG]` khắp bảng (cảnh báo khi một bảng có hơn 2 chỗ) | ibangtam | W |
| B6 | "Không chỉ… mà còn" tối đa 1 lần mỗi bài; không có 3 gạch đầu dòng liền cùng khuôn "**Nhãn:** câu" | ibangtam | W (siết WR đối lập hiện có) |
| B7 | Không đổi mức chắc chắn khi biên tập: không biến "có thể" thành "phải", không thêm "cam kết", "bảo đảm" (kiểm bằng cách đếm trước và sau lượt biên tập) | bGiaHuy | H (chỉ cho lượt biên tập ở đợt 2) |
| B8 | Lượt biên tập chỉ sửa đoạn dính từ 2 dấu hiệu văn máy trở lên; không đụng câu mở 40–60 từ, FAQ, meta, bảng số liệu (chống sửa oan) | ibangtam | prompt và rule code kiểm lại |
| B9 | Danh sách "Thực thể nên nhắc" 8–15 khái niệm lấy từ đối thủ, gắn 2–3 thực thể cho mỗi H2 chính (hiện đã có rule thực thể, chỉ siết số lượng) | ibangtam | W |

**Đầu ra khi xuất** (code, không dùng AI): thêm khối JSON-LD `FAQPage` từ chính khối FAQ trong bài (câu hỏi và trả lời khớp nguyên văn), tùy chọn dán cạnh bài. Rank Math đã tự sinh schema Article, nên phần này không bắt buộc; để người duyệt chọn.

**Không lấy:**
- Mức rủi ro ngành (sức khỏe, tài chính, pháp lý): Hupuna bán bao bì nên luôn là mức thấp.
- Bảng nguồn "đã đọc thật" cho mọi con số và dẫn nguồn ngoài: writer không tra web; số ngoài catalog và thông tin Hupuna đã được rule thông số và rule viện dẫn mơ hồ xử lý.
- Tiêu đề, meta song ngữ, đăng WordPress, ảnh AI, internal link, lịch nội dung: ngoài phạm vi phase 1.
- Số H2 cố định 9 (sonlovinbot): dàn ý của mình đã tự quyết số mục theo từ khóa.

Làm xong, chạy lại bài #16 và đo: số lần lặp lõi phi/quấn tay, số đoạn bọc gió, số cảnh báo, số từ sáo.

### Đợt 2: viết theo cụm và biên tập
1. **Chia dàn ý thành cụm 2–3 H2** (`draft_service.py`). Mỗi cụm nhận toàn bộ dàn ý (để biết mục nào đã thuộc về cụm khác) và, với cụm sau, tóm tắt 1–2 dòng những gì cụm trước đã nói. Các cụm vẫn chạy song song được cho cụm không phụ thuộc; cụm có tóm tắt chạy nối tiếp theo thứ tự. Mặc định chạy nối tiếp từng nhóm 2 cụm để ưu tiên chất lượng; thời gian chấp nhận được tăng so với hiện nay (ước 35 giây lên 60–80 giây).
2. **Lượt biên tập sửa thẳng vào bài** thay cho lượt rà chỉ đưa đề xuất: bỏ lặp ý, thống nhất thuật ngữ, cân độ dài, giữ nguyên dữ kiện và `[CẦN BỔ SUNG]`. Lưu bản AI gốc trước biên tập (dùng `Editable` hiện có); UI hiện "AI đã sửa N chỗ" và nút quay về bản trước. Lượt này không được thêm số, tên, cam kết mới (rule code kiểm lại sau khi sửa).
3. **Model:** Qwen3.8-max cho dàn ý và lượt biên tập; GLM-5.3-Flash cho viết cụm; thêm vào prompt giới hạn khoảng 1.300 từ. Đặt trong `config.py` và `.env.example`. Ước chi phí mỗi bài khoảng $0,03–0,05 (chỉ 2 lượt dùng Qwen3.8-max), so với $0,16 nếu dùng Qwen3.8-max cho cả bài.
4. Chạy lại #16 và hai từ khóa khác (một từ khóa sản phẩm, một từ khóa blog) để so.

## 5. Thiết kế giao diện (đợt 3)

Giữ nguyên ngôn ngữ hiện có (thanh bên navy, nhấn vàng, thẻ `card`, `steps`, `badge`, `Shell`, `SidePanel`). Không thêm phong cách mới: yêu cầu là đồng bộ.

**Khung trang** (giống `research/[id]`):
- Thẻ đầu trang: liên kết "← Danh sách bài", từ khóa chính làm tiêu đề, dòng trạng thái ("Đang viết · 1.536 từ · 8 mục · 6 FAQ"), nhãn dạng bài, menu "Thao tác khác ▾" (Lịch sử bản, Viết lại cả bài, Tải HTML).
- **Thanh bước** thay cho ba tab: Dàn ý → Viết → Kiểm tra → Duyệt và xuất. Bước hiện tại đánh dấu active, bước đã xong có dấu ✓, bước chưa mở bị khóa. Bấm vào bước đã mở để quay lại (giữ nguyên cơ chế giữ editor mounted).
- Khi AI chạy: thanh tiến độ trong thẻ đầu trang, ghi rõ "Đang viết cụm 2/4", không để người dùng đoán.
- Thẻ nhắc việc kiểu "5 từ cần bạn xem": "3 lỗi chặn cần xử lý · Xem ngay", "AI đã sửa 7 chỗ · Xem".

**Bảng tổng quan** (giống `ResearchOverviewPanel`): điểm onpage dạng đồng hồ (12/13), số từ so với mục tiêu, lỗi chặn, gợi ý, mục ★ khác biệt đã có hay chưa, chặn/gợi ý theo mục.

**Không gian làm việc** (giống `Workspace` của nghiên cứu: danh sách bên trái, nội dung bên phải):
- Trái: Tiêu đề và meta, từng mục theo dàn ý (nhãn: số từ, số lỗi, ★), FAQ, Ghi chú. Trên màn nhỏ thành ô chọn.
- Phải: soạn mục đang chọn (soạn tại chỗ), thay vì một trang dài.
- Thẻ SEO Google, 13 mục onpage, luật, đề xuất AI chuyển vào **SidePanel** mở từ nút "Kiểm tra SEO" và "Đề xuất AI (N)". Không còn cột phải dài.

**Trạng thái và truy cập:** đủ 4 trạng thái (tải, trống, lỗi có thử lại, thành công); chiều rộng tối thiểu 768 px; tương phản WCAG AA; không đổi hành vi nút "Cho qua", "AI sửa", "Duyệt".

Làm theo từng bước, mỗi bước chụp màn so với hai màn nghiên cứu trước khi sang bước sau.

## 6. Kế hoạch (3 đợt, mỗi đợt kiểm riêng)

| Đợt | Việc | Kiểm xong khi |
|---|---|---|
| 1 | 9 luật dàn ý (D1–D9) và 9 luật bài viết (B1–B9) ở mục trên, kèm test cho từng rule | `npm test` (API, writer, shared) xanh; chạy lại #16, so số lặp ý và cảnh báo |
| 2 | Chia cụm, tóm tắt liên cụm, lượt biên tập sửa thẳng + lưu bản gốc + quay về, cấu hình model, giới hạn 1.300 từ | Test mới xanh; chạy 3 từ khóa, đọc bài, đo thời gian và chi phí |
| 3 | Khung trang, thanh bước, bảng tổng quan, không gian làm việc, SidePanel kiểm tra | `type-check`, `lint`, `build` xanh; thử thật trên trình duyệt ở 768 px và 1536 px, đủ 4 trạng thái |

Mỗi đợt tách commit riêng, không push khi chưa có lệnh.

## 7. Rủi ro và việc để người làm quyết

- Viết cụm tăng thời gian chờ; nếu quá 90 giây thì quay về chạy song song nhóm lớn hơn.
- Lượt biên tập có thể làm mất `[CẦN BỔ SUNG]` hoặc thêm số mới; có rule code kiểm lại sau khi sửa.
- Kích thước cụm (2 hay 3 H2) và chữ viết trên UI là quyết định của người làm.
- Phần "Ý bắt buộc từ đối thủ" vẫn lẫn rác (tên đối thủ, chữ menu); chưa nằm trong thiết kế này, nên mở việc riêng.
- Chưa có model nào qua được trong bốn ứng viên Contributor; GLM-5.3-Flash chưa chạy lặp nhiều lần nên kết quả "ổn định" mới dựa trên một bài.
