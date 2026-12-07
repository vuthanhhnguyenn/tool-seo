# Phong văn hupuna.com

Hướng dẫn viết bài cho tool, rút từ chính bài đăng trên hupuna.com. Dùng khi viết hoặc biên tập bài mới.

**Cách làm:** tải toàn bộ 916 bài qua WordPress REST API (14/01/2023 – 30/11/2026), bỏ HTML và các khối plugin (form liên hệ, chấm sao) rồi đo bằng script; đọc bằng mắt dàn ý + đoạn đầu/giữa/cuối của 69 bài trải đều 4 năm và 12 bài toàn văn (cả bài 213 từ và bài 8.539 từ). Mọi con số dưới đây là kết quả đo trên mẫu đó; số bài đăng theo năm: 2023: 210, 2024: 92, 2025: 225, 2026: 389.

## 1. Số liệu tổng quan (mẫu 916 bài)

| Chỉ số | Kết quả |
|---|---|
| Độ dài | trung bình 1.865 từ; trung vị 1.698; p25 1.348; p75 2.252; p90 2.830; dài nhất 8.539 |
| Phân bố độ dài | 56,3% bài nằm trong 1.500–3.000 từ; 7,8% trên 3.000; chỉ 0,9% dưới 500 |
| H2 | trung bình 4,7; trung vị 5; p90 7; nhiều nhất 12 |
| H3 | trung bình 5,4; 71,2% bài có H3; H4 gần như không dùng (0,2) |
| Danh sách | 93,3% bài có `<ul>/<ol>` |
| Bảng | 34,2% bài có bảng (2023: 4,3% → 2026: 55,3%) |
| FAQ | 22,3% bài có mục H3 dạng câu hỏi; 15,8% có heading "Câu hỏi thường gặp" |
| Link nội bộ | 99,6% bài có, trung bình 4,5 link/bài |
| In đậm | khoảng 10,6 lần/1.000 từ |
| Tiêu đề | trung vị 55 ký tự, trung bình 54,1; 84,7% nằm trong 40–65 ký tự |
| Tiêu đề — đặc điểm | 16,6% có chữ số; 3,1% có năm; 16,5% có dấu ":" hoặc "–"; 23,7% là câu hỏi |
| Câu | 20,6 từ/câu (p10 15,6; p90 25,5) |
| Đoạn | 35,7 từ/đoạn (p90 49,2); trung bình 54,7 đoạn/bài; đoạn mở đầu ~90 từ, 3,2 câu |
| Số liệu | 39,6 chữ số/bài (trung vị 27); 52,3% bài có đơn vị đo (mm, cm, gsm, lớp, cuộn) |
| Giá | chỉ 14,5% bài có con số giá cụ thể kiểu 120.000; 1,3% có khoảng giá; 44,9% bài có nhắc "giá/báo giá" |
| Kết bài | 68,1% đoạn cuối có lời mời liên hệ |

**Xưng hô (tỉ lệ bài có dùng / số lần trên 1.000 từ):** "bạn" 96,2% / 4,3 · "khách hàng" 82,8% / 2,9 · "doanh nghiệp" 76,4% / 2,4 · "chúng tôi" 58% / 1,0 · "mình" 49,3% / 0,5 · "quý khách" 19,7% / 0,2 · "chúng ta" 16,4% / 0,1 · "Hupuna" 98,9% / 3,9. Gần như không dùng "quý công ty" (1,4%).

**Thay đổi theo năm** (đáng chú ý khi chọn giọng mẫu):

| Năm | Từ/bài | H2 | Có bảng | Có mục hỏi–đáp | "chúng tôi" | Mở bài "Hiện nay/Ngày nay/Trong bối cảnh" | Số/bài |
|---|---|---|---|---|---|---|---|
| 2023 | 1.385 | 3,6 | 4,3% | 9% | 85,2% | 34,3% | 19,3 |
| 2024 | 1.844 | 4,6 | 27,2% | 8,7% | 69,6% | 29,3% | 39,4 |
| 2025 | 1.766 | 4,3 | 28,4% | 23,1% | 42,7% | 17,3% | 31,8 |
| 2026 | 2.184 | 5,6 | 55,3% | 32,1% | 49,4% | 12,3% | 55,1 |

Bài 2023–2024 là bản người viết, câu ngắn hơn, ít bảng, nhiều "chúng tôi". Bài 2026 dài hơn, nhiều bảng và mục hỏi–đáp, câu văn đều đều và lộ dấu vết máy viết (xem mục 6). **Lấy giọng 2023–2025 làm chuẩn, giữ phần kỹ thuật tốt của 2026.**

## 2. Giọng văn

- **Xưng hô:** gọi người đọc là "bạn" gần như tuyệt đối. Nói về mình thì hai cách: "chúng tôi" (trang trọng hơn) và gọi thẳng tên "Hupuna" ở ngôi thứ ba — cách thứ hai mới là nét riêng: "Hupuna đã thiết kế lại toàn bộ mẫu hộp carton 3 lớp sóng E", "Tại Hupuna, mỗi đơn hàng dù lớn hay nhỏ đều được vận hành bởi hệ thống máy móc hiện đại". "Quý khách" chỉ dùng ở câu thông báo/trang trọng, không dùng ở thân bài.
- **Mức trang trọng:** trung tính, thân mật vừa. Không dùng "quý vị", không dùng từ hành chính. Có câu mời trực tiếp: "Hãy cùng Hupuna khám phá…", "Đừng ngần ngại liên hệ…", "Còn chần chừ gì mà không…".
- **Cách dẫn dắt:** nêu vấn đề của người đọc trước, giải thích sau, chốt bằng việc cần làm. Bài kiến thức đi theo đường: định nghĩa → cấu tạo/đặc điểm → ứng dụng → lưu ý → Hupuna làm được gì.
- **Nhịp câu:** trung bình 20,6 từ/câu, tức là câu vừa, không dài dòng. Nhiều đoạn chỉ 2–4 câu. Câu ngắn dùng để chốt ý: "Đây không phải là một câu nói cường điệu." Câu dài dùng khi liệt kê quy cách, quy trình.
- **Giải thích thuật ngữ:** luôn có mục "… là gì?" và mở đầu bằng chính từ khóa (in đậm/nghiêng), rồi một câu định nghĩa đủ ý. Ví dụ: "**Cấn bế** là một phương pháp được áp dụng rộng rãi trong quá trình sản xuất hộp carton." Sau đó mới tới cấu tạo, phân loại, ứng dụng. Từ chuyên môn đặt trong ngoặc tiếng Anh khi cần: "nắp gài cùng chiều (Straight Tuck End – STE)", "hộp nắp đối (RSC)".
- **Cách nói về công ty:** không khoe chung chung, mà gắn với năng lực cụ thể (máy móc, số lớp sóng, quy cách gia công, thời gian, khu vực giao hàng). 55% bài có một H2 riêng dành cho Hupuna, thường đặt gần cuối bài.
- **Số liệu:** dùng số thật khi đã có (kích thước, định lượng giấy, số lớp, số bước, thời gian, mức giảm %), nhưng không bịa giá. Vì vậy phần lớn bài nói "giá cạnh tranh" mà không nêu con số — đây là điểm yếu cần cải thiện (mục 5).

## 3. Cấu trúc bài thường gặp

Khung chung, dùng được cho hầu hết bài (khoảng 1.700–2.200 từ, 4–6 H2):

1. **Mở bài** (~90 từ, 2–4 câu): bối cảnh hoặc câu hỏi của người đọc → vì sao quan trọng → hứa hẹn nội dung bài.
2. **H2 "X là gì?"** – định nghĩa 1–2 câu + đặc điểm cốt lõi.
3. **H2 phân loại / cấu tạo / quy cách** – có H3 cho từng loại, ưu tiên bảng khi so từ 3 phương án trở lên.
4. **H2 ứng dụng / lợi ích** – gắn với ngành hàng cụ thể (F&B, mỹ phẩm, nông sản, điện tử, xuất khẩu).
5. **H2 "Những lưu ý khi…" / "Cách chọn…"** – danh sách 4–7 ý, mỗi ý 1–3 câu giải thích.
6. **H2 về Hupuna** – năng lực cụ thể + dịch vụ + khu vực giao hàng.
7. **Kết bài** – 1 đoạn tổng kết giá trị + 1 đoạn CTA (điện thoại/hotline, để lại thông tin).

Theo loại bài:

- **Kiến thức ("X là gì?")**: định nghĩa → đặc điểm → phân loại → ứng dụng → lưu ý → Hupuna. Ví dụ `/ong-loi-giay/` (5 H2, 21 H3), `/hop-nap-gai-2-dau/`.
- **So sánh / phân biệt**: tiêu chí chung → bảng so sánh từng tiêu chí → "nên chọn loại nào" theo tình huống → CTA. Ví dụ `/muc-in-offset-la-loai-muc-gi/`, `/tui-giay-va-tui-nilon/`, `/in-rieng-va-in-ghep/`.
- **Hướng dẫn chọn mua / báo giá**: lợi ích → tiêu chí chọn → bảng quy cách → yếu tố ảnh hưởng giá → quy trình đặt hàng → báo giá. Ví dụ `/in-hop-giay/`, `/chat-lieu-giay-in-vo-hop/`.
- **Hướng dẫn làm / thủ công (DIY)**: lợi ích → nguyên vật liệu → từng bước (H3 "Bước 1…") → mẫu tham khảo → lưu ý. Ví dụ `/gap-tui-giay/`, `/lam-lau-dai-bang-bia-cat-tong/`.
- **Bài địa phương ("mua … tại quận X")**: nhu cầu tại địa phương → thị trường/đặc điểm khu vực → Hupuna tại địa phương → CTA. Chỉ 2–3 H2, ~900–1.300 từ. Ví dụ `/mua-thung-carton-quan-7/`, `/hop-carton-gia-lam/`.
- **Tình huống / tư vấn (2025–2026)**: kể một ca cụ thể ("Tiệm Gà Rán", "Sai 1cm hỏng cả đơn hàng", "Cọc in cọc khuôn") → phân tích nguyên nhân → checklist cho người đọc. Ví dụ `/hop-carton-dung-thuc-pham/`, `/sai-1cm-hong-ca-don-hang/`.

**FAQ:** chỉ 15,8% bài có heading FAQ, nhưng 65,5% bài có ít nhất một H2 dạng câu hỏi. Khi có FAQ, đặt gần cuối (trước mục Hupuna), mỗi câu hỏi là một H3, trả lời 2–4 câu, câu đầu trả lời thẳng ("Có.", "Không.", "Điều này phụ thuộc…").

**Mẫu câu mở đầu hay gặp:** "Bạn đang…?" (4,6% đoạn mở), "Hiện nay/Ngày nay/Trong bối cảnh…" (12–34% tùy năm), định nghĩa thẳng "X là…", hoặc một tình huống cụ thể. **Kết bài:** "Trên đây là… Hy vọng… Hãy liên hệ Hupuna…" là công thức phổ biến nhất.

## 4. Mẫu câu và từ vựng đặc trưng

Cụm lặp nhiều nhất (tỉ lệ bài có chứa): "phù hợp với" 65,5% · "trong quá trình" 57,5% · "dưới đây là" 49,3% · "để đảm bảo" 48,9% · "số lượng lớn" 47,7% · "các sản phẩm" 46,1% · "theo yêu cầu" 45,3% · "hãy liên hệ" 44,2% · "tiết kiệm chi phí" 41,7% · "tối ưu chi phí" 34,6% · "nhận diện thương hiệu" 33,7% · "đóng vai trò" 34,7% · "bạn có thể" 37,2% · "nếu bạn đang" 35,3% · "bạn đang tìm" 31,4% · "bài viết này" 32,5%. Đây là vốn từ của họ, nhưng cũng chính là chỗ dễ sáo — dùng 1–2 lần/bài, đừng rải khắp.

Ví dụ ngắn (nguyên văn, mỗi câu dưới 20 từ):

1. "Bạn đang muốn làm cho mình một chiếc túi giấy đẹp, ấn tượng để đựng sản phẩm?" — https://hupuna.com/gap-tui-giay/
2. "Cấn bế là một phương pháp được áp dụng rộng rãi trong quá trình sản xuất hộp carton." — https://hupuna.com/ky-thuat-can-be-va-bo-chap/
3. "Không có một công thức cụ thể nào cho việc pha màu mực in offset." — https://hupuna.com/muc-in-offset-la-loai-muc-gi/
4. "Có thể thấy, công dụng của băng dính rất đa dạng." — https://hupuna.com/ung-dung-cua-bang-dinh/
5. "Xốp nổ hoạt động dựa trên cơ chế các hạt bong bóng khí nhỏ triệt tiêu lực tác động từ bên ngoài." — https://hupuna.com/nhung-loi-dong-goi-voi-xop-no/
6. "Đừng để những trái xoài chất lượng bị mất giá chỉ vì lớp bao bì thiếu chuyên nghiệp!" — https://hupuna.com/in-thung-carton-dung-xoai/
7. "Đây không phải là một câu nói cường điệu." — https://hupuna.com/sai-1cm-hong-ca-don-hang/
8. "Hupuna hiểu rằng việc giao nhận là khâu cuối cùng nhưng quan trọng nhất." — https://hupuna.com/hupuna-giao-hang-hop-carton-bang-nhung-don-vi-nao/
9. "Rất nhiều khách hàng khi đặt sản xuất hộp và in ấn tại Hupuna đều thắc mắc…" — https://hupuna.com/coc-in-coc-khuon/
10. "Làm robot bằng bìa cát tông cũ không hề phức tạp như ba mẹ nghĩ." — https://hupuna.com/lam-robot-bang-bia-cat-tong/
11. "Trong vài giây ấy, hầu như họ chỉ nhìn thấy bao bì." — https://hupuna.com/bao-bi-banh-trung-thu/
12. "Số lượng đặt hàng tối thiểu tại Hupuna không bị giới hạn như nhiều đơn vị sản xuất khác." — https://hupuna.com/so-luong-dat-hang-toi-thieu/
13. "Việc chọn sai chất liệu giấy in vỏ hộp có thể khiến doanh nghiệp lãng phí tới 30% ngân sách marketing…" — https://hupuna.com/chat-lieu-giay-in-vo-hop/
14. "Giấy Carbonless nghe có vẻ khá xa lạ với chúng ta." — https://hupuna.com/giay-carbonless-la-gi/

Cách nói khác nên bắt chước: gọi thẳng tên "Hupuna" thay "chúng tôi" ở câu nêu việc đã làm; dùng "mình" khi thân mật ("cùng mình tìm hiểu"); nêu con số ngay sau lời khuyên ("quấn tối thiểu 2-3 lớp", "dư khoảng 2-3cm mỗi chiều"); hỏi lại người đọc trước khi giải thích ("Vậy đâu là những lỗi cần tránh?").

## 5. Điểm mạnh nên giữ, điểm yếu nên cải thiện

**Giữ:**
- Cấu trúc rõ, đúng ý định tìm kiếm; mỗi mục trả lời một câu hỏi cụ thể.
- Thông tin kỹ thuật thật: quy cách, số lớp sóng, định lượng giấy, quy trình từng bước, bảng so sánh (34,2% bài có bảng).
- Ví dụ và ca thực tế, giọng tư vấn chứ không phải giọng quảng cáo thuần.
- Câu vừa phải (20,6 từ), dễ đọc trên điện thoại.
- Luôn có phần nói rõ Hupuna làm được gì và mời liên hệ — giữ, nhưng viết cụ thể hơn.

**Cải thiện:**
- **Lặp từ khóa:** trung bình 19,8 lần in đậm/bài (~10,6 lần/1.000 từ), phần lớn là in đậm lại từ khóa chính. Nên giảm còn 2–3 lần, ưu tiên đầu bài, một H2 và kết bài.
- **Câu sáo mở/kết:** "Hiện nay…", "Trong bối cảnh…", "Trên đây là…", "Hy vọng…", "Như vậy…". Thay bằng tình huống hoặc số liệu cụ thể.
- **Đoạn dài:** trung bình 35,7 từ, p90 gần 50 từ. Nên 20–30 từ/đoạn, tối đa 4 câu.
- **Thiếu số liệu:** chỉ 14,5% bài có giá cụ thể, 1,3% có khoảng giá; nhiều bài nói "giá cạnh tranh" mà không có mốc nào. Bổ sung khoảng giá, thời gian sản xuất, mức giảm theo số lượng — lấy từ catalog hoặc để trống chứ không bịa.
- **Bài địa phương na ná nhau:** các bài "mua … tại quận X/huyện Y" chỉ đổi địa danh; cần chi tiết riêng của khu vực (kho bãi, ngành hàng, thời gian giao).
- **Lỗi chính tả và câu cụt:** khá phổ biến trong kho bài ("đễ kiếm", "Sịnh viên", "B ài toán", câu thiếu vế). Bài mới phải soát lỗi.
- **Khối ">>> Có thể bạn quan tâm"** xuất hiện ở 59,3% bài và thường chèn giữa bài, làm gãy mạch đọc. Đặt link nội bộ trong câu hoặc ở cuối mục, không chèn giữa đoạn.

## 6. Dấu hiệu "văn AI" cần tránh

Viết cho người Việt đọc, không viết cho máy chấm. Mỗi mục là một lỗi thường gặp cùng cách sửa theo giọng Hupuna.

1. **Mở bài kiểu "Trong thời đại ngày nay".** Xấu: "Trong thời đại ngày nay, bao bì đóng vai trò vô cùng quan trọng." → Viết lại: "Một chiếc hộp móp góc có thể làm khách đánh giá 1 sao dù bánh vẫn ngon." (mở bằng tình huống, như bài `/hop-carton-dung-thuc-pham/`).
2. **Kết bài tổng kết sáo.** Xấu: "Tóm lại, bao bì đóng vai trò quan trọng trong sự phát triển của doanh nghiệp." → Viết lại: "Nếu đơn của bạn hay bị hoàn vì móp hộp, gửi kích thước và loại hàng, Hupuna sẽ tính lại quy cách trong ngày." (kết bằng việc làm được).
3. **Tính từ tâng bốc.** Xấu: "sản phẩm vô cùng tuyệt vời, đẳng cấp, hoàn hảo". → Viết lại bằng chi tiết kiểm chứng: "hộp 3 lớp sóng E, chịu được 30kg, xếp 5 lớp vẫn không bẹp".
4. **Ba ý liệt kê máy móc.** Xấu: "Thứ nhất… Thứ hai… Thứ ba…" cho mọi mục. → Viết lại: gộp thành một đoạn 2–3 câu, chỉ đánh số khi thật là quy trình (như "Bước 1… Bước 4…" trong bài hướng dẫn).
5. **"Không chỉ … mà còn" lạm dụng.** Cụm "mà còn là" có ở 33,6% bài. Xấu: "Bao bì không chỉ bảo vệ sản phẩm mà còn là công cụ marketing hiệu quả." → Viết lại: "Bao bì bảo vệ sản phẩm. Nó cũng là thứ duy nhất khách cầm trên tay trước khi mở hàng."
6. **Gạch đầu dòng in đậm tiêu đề mọi dòng.** Xấu: "**Tiết kiệm chi phí**: … **Tăng doanh thu**: …" cho cả bài. → Viết lại: chỉ dùng khi mỗi dòng là một mục tra cứu (quy cách, bảng giá); còn lại viết thành câu.
7. **Lặp cấu trúc câu.** Xấu: "Điều này giúp tiết kiệm chi phí. Điều này cũng giúp tăng độ bền. Điều này còn giúp…". → Viết lại: đổi chủ ngữ và độ dài câu, có câu ngắn chốt ý.
8. **Nhấn mạnh quá đà.** Xấu: "cực kỳ quan trọng!!!", "vô cùng cấp thiết". → Viết lại: bỏ hẳn từ nhấn, để số liệu tự nói.
9. **Không có số liệu.** Xấu: "giá cả phải chăng, phù hợp mọi ngân sách". → Viết lại: "thùng 3 lớp 30x30x30 giá khoảng 8.000–12.000đ/cái, giảm theo số lượng" (chỉ khi số này có trong catalog).
10. **Gạch ngang dài (—) rải khắp câu.** Hupuna dùng gạch ngang ngắn cho liệt kê phụ, không dùng để nối mệnh đề. → Viết lại thành hai câu hoặc dùng dấu phẩy.
11. **Mở mỗi mục bằng "X là yếu tố quan trọng hàng đầu".** Xấu: "Chất liệu là yếu tố quan trọng hàng đầu." → Viết lại: vào thẳng vấn đề "Giấy quá mỏng thì hộp móp trước khi tới tay khách."
12. **Danh từ hóa liên tục.** Xấu: "việc lựa chọn… việc đảm bảo… việc tối ưu…". → Viết lại: dùng động từ — "chọn đúng loại giấy", "giữ hộp không móp", "tiết kiệm 10–20%".

## 7. Checklist 10 dòng khi biên tập

1. Tiêu đề 50–60 ký tự, từ khóa chính nằm ở nửa đầu, không nhồi năm nếu không cần.
2. Mở bài dưới 100 từ, vào đúng vấn đề của người đọc, không mở bằng "Trong thời đại/Trong bối cảnh".
3. Có mục "X là gì?" hoặc định nghĩa rõ ngay đoạn đầu nếu bài là kiến thức.
4. 4–6 H2, H3 chia nhỏ mục dài; mỗi H2 trả lời một câu hỏi cụ thể.
5. Đoạn 20–30 từ, tối đa 4 câu; câu trung bình khoảng 20 từ, xen câu ngắn để chốt ý.
6. Có ít nhất một bảng hoặc danh sách khi so từ 3 phương án trở lên.
7. Số liệu cụ thể (kích thước, định lượng, số lớp, thời gian, giá) và mỗi số phải truy được về catalog; thiếu thì ghi "cần bổ sung".
8. Từ khóa chính xuất hiện 2–3 lần, không in đậm mọi lần xuất hiện.
9. Thêm mục hỏi–đáp 3–5 câu nếu bài có ≥3 câu hỏi người mua thường hỏi, trả lời thẳng ở câu đầu.
10. Kết bài một đoạn tổng kết ngắn + một câu CTA cụ thể (việc cần làm, không phải "hãy liên hệ ngay" chung chung); đọc lại để bỏ câu sáo, lỗi chính tả, khối ">>>" chen giữa bài.
