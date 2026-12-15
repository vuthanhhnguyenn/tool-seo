# Văn phong bài viết: giống trang top của Hupuna

## Mục đích

Bài AI viết đọc cứng và lộ ghi chú nội bộ. Ví dụ là bài "túi giấy đựng quà Tết" (14/12):

- Lặp cả cụm từ khóa gần như mỗi đoạn.
- "Bạn nên" khắp bài, câu nào cũng rào đón, nhịp câu đều đều.
- Có câu "một tài liệu ghi 210…".
- Không có đoạn kết.

Mục tiêu là bài đọc giống các trang Hupuna đang top Google: giọng giảng giải thong thả cho người mua, có giọng bán hàng ở mức vừa phải. Người dùng chốt phạm vi ngày 15/12.

Căn cứ để đặt mức:

- Nguồn: 8 trang Hupuna top 1–3, lấy từ `serp_cache` (khoảng 22.000 từ).
- Cụm bán hàng xuất hiện dưới 1 lần mỗi 1.000 từ.
- Trang top tốt nhất (`hop-giay-cat-cnc`) gần như không dùng cụm nào.
- Người dùng chọn trần **4 lần mỗi 1.000 từ**.

## Mục tiêu

1. Cho AI dùng giọng bán hàng có giới hạn. Luật cảnh báo theo mật độ, không cảnh báo theo từng lần xuất hiện.
2. Bắt bằng code các lỗi giọng mà luật hiện tại để lọt:
   - lặp cụm từ;
   - đuôi câu treo;
   - nhịp câu đều;
   - câu kể chuyện nguồn.
3. Dọn một nhóm cụm hành chính bằng code, không gọi AI.
4. Prompt dạy cách viết cụ thể: phép thử thay tên đối thủ, cơ chế thay cảm giác, mẫu mở bài, lượt biên tập được sửa giọng.
5. Có số đo trước và sau trên cùng một bài.

## Không làm

- Không đổi ba mức dữ kiện.
- Không đổi các luật về Hupuna và cam kết: G-01, WR-60, WR-61, WR-29, WR-21.
- Không thêm thư viện.
- Không dùng máy dò văn AI.
- Không đổi số từ mục tiêu của bài.

## Không được xảy ra

- Bài dày cụm sáo hơn trang top.
- AI bịa thông số để vượt phép thử thay tên đối thủ. Thiếu dữ liệu thì vẫn ghi `[CẦN BỔ SUNG: …]`.
- Bảng thay bằng code làm sai ngữ pháp hoặc đổi nghĩa câu.
- Bài khen Hupuna khi ô "Thông tin của Hupuna" không có căn cứ.

## Cách đã cân nhắc

1. **Nới có mức (đã chọn).** Prompt cho dùng; luật đếm mật độ, quá 4 lần mỗi 1.000 từ mới cảnh báo.
2. **Bỏ hẳn lệnh cấm.** AI vốn thích các cụm này, nên sẽ dày hơn trang top.
3. **Chỉ sửa prompt, giữ luật.** Mỗi bài sẽ có hàng loạt cảnh báo phải bỏ qua bằng tay.

Phép thử thay tên đối thủ (lấy từ seo-skills `unslop-seo`) đi kèm cách 1, để câu bán hàng phải gắn với một thông số.

## Thiết kế

### 1. Nhóm cụm bán hàng và luật mật độ (API, `apps/api/src/core/rules`)

**Danh sách mới `salesPhrases`** trong `phrases.vi.json`:

- Ít nhất các cụm đếm được trên trang top: "đặc biệt", "quý khách", "không chỉ", "vượt trội", "mang đến", "tối ưu", "tối ưu hóa", "nâng tầm", "hàng đầu", "tốt nhất", "hoàn hảo", "đáp ứng mọi nhu cầu", "giải pháp", "chất lượng cao", "sở hữu".
- Chuyển các cụm này **ra khỏi** `banned`, `structures` và `superlatives`.
- Nhóm `contrasts` giữ nguyên danh sách, nhưng WR-10 thôi giới hạn "tối đa 2". "Không chỉ" được đếm trong nhóm mới.

**Luật mới WR-74 (mức W): giọng bán hàng dày.**

- Tổng số lần xuất hiện của mọi cụm `salesPhrases` chia cho số từ, nhân 1.000.
- Lớn hơn 4 thì báo một finding. Quote là câu có lần xuất hiện vượt ngưỡng đầu tiên.
- Message nêu mật độ thực tế.

**Phạm vi đếm:** cùng văn bản mà các luật bề mặt khác đang chấm (mở bài, thân bài, FAQ).

**Thêm khóa mới vào cấu hình:**

- Thêm `salesPhrases` vào `fileSchema` trong `rule-config.ts`.
- Thêm vào trang quản lý cụm từ nếu trang đó liệt kê khóa cố định.
- Builder kiểm tra Mongo có bản ghi ghi đè (`getRuntimePhraseOverrides`) cho `banned`, `superlatives` hoặc `structures` không. Nếu có, ghi đè đó sẽ giữ lại các cụm vừa chuyển đi: báo lại cho người dùng, không tự xóa.

**WR-61 (mức H) giữ nguyên.** Nó vẫn đọc danh sách cụm tuyệt đối để bắt câu khen Hupuna. Builder phải đảm bảo WR-61 vẫn thấy "hàng đầu", "tốt nhất", "hoàn hảo", "uy tín nhất" sau khi chuyển danh sách, ví dụ cho WR-61 đọc cả `superlatives` lẫn `salesPhrases`.

**WR-14** không còn cảnh báo các cụm đã chuyển sang `salesPhrases`.

**WR-05 (nói về chính bài)** cho phép đúng một câu dẫn trong mở bài, kiểu "Bài viết dưới đây, Hupuna…". Từ câu thứ hai, hoặc ở thân bài, vẫn cảnh báo.

### 2. Luật giọng mới (mức W, API)

| ID | Bắt gì | Ngưỡng ban đầu |
|---|---|---|
| WR-75 | Lặp cụm: một cụm từ 3 đến 5 từ (không tính từ khóa phụ) lặp ở quá nhiều đoạn; riêng từ khóa chính lặp nguyên văn ở quá nửa số đoạn | Cụm 3+ từ xuất hiện ở hơn 40% số đoạn; từ khóa chính ở hơn 50% số đoạn |
| WR-76 | Đuôi câu treo: câu kết bằng mệnh đề ", giúp …", ", nhằm …", ", góp phần …", ", từ đó giúp …" | Hơn 2 lần mỗi 1.000 từ |
| WR-77 | Nhịp câu đều: trong một mục có từ 5 câu trở lên, độ lệch chuẩn độ dài câu quá nhỏ, hoặc không có câu nào từ 10 từ trở xuống | Độ lệch chuẩn dưới 4 từ, hoặc 0 câu ngắn |
| WR-78 | Kể chuyện nguồn với người đọc: "một tài liệu ghi", "tài liệu khác", "chưa được xác nhận", "chưa thống nhất", "không xác nhận", "theo nguồn" | Mỗi lần gặp. Thêm các cụm này vào `internalTerms` nếu luật cũ đã đọc danh sách đó; nếu không thì làm luật riêng |

- Ngưỡng là giá trị khởi đầu và có thể chỉnh trong quản lý luật. Builder kiểm lại các ngưỡng trên bài hộp carton: bài đó **không được** chạm WR-75, WR-76, WR-77 (trừ khi chính bài đó dày thật thì ghi lại).
- Mỗi luật có mục trong `rule-registry.ts` (tiêu đề, mô tả tiếng Việt) và test trong file `.spec.ts` cạnh nó, mỗi luật một ca bắt và một ca không bắt.

### 3. Dọn bằng code (writer, Python)

Hàm thuần `clean_voice(text) -> (text, changes)` đặt trong `apps/writer/writer/voice_cleanup.py`. Hàm làm hai việc.

**a. Xóa ký tự vô hình**: khoảng trắng không độ rộng, dấu điều hướng, soft hyphen, BOM. Đổi khoảng trắng lạ thành khoảng trắng thường.

**b. Thay một đổi một** theo bảng nhỏ, bảo thủ, nằm trong `apps/writer/prompts/voice-replacements.json` (dữ liệu, không viết cứng trong code). Ví dụ:

- "tiến hành việc " → ""
- "tiến hành " + động từ → động từ, chỉ khi theo sau là một động từ thuộc danh sách (đo, kiểm tra, đóng, dán…)
- "thực hiện việc " → ""
- "một cách hiệu quả" → ""
- "trong quá trình sử dụng" → "khi dùng"

Mỗi dòng của bảng có ca kiểm thử. Không thay cụm nào nằm trong `[CẦN BỔ SUNG: …]`, trong bảng hoặc trong anchor của link.

**Khi nào chạy:**

- Sau khi viết xong từng mục, trước khi chấm luật.
- Một lần nữa khi xuất HTML (cho phần chữ người dùng tự sửa).

Danh sách thay đổi được ghi vào ghi chú phiên bản bản nháp, ví dụ "Dọn văn: 3 chỗ".

### 4. Prompt (writer, `apps/writer/prompts/`)

**`writer.md`**

- Bỏ câu cấm "mang đến", "sở hữu", "tối ưu", "vượt trội", "không chỉ… mà còn", "đóng vai trò".
- Thay bằng: được dùng giọng bán hàng như trang Hupuna, tối đa khoảng 4 lần mỗi 1.000 từ, và câu bán hàng phải có thông số hoặc cách làm đi kèm.
- Thêm **phép thử thay tên đối thủ**: đoạn nào dán sang web công ty khác vẫn đúng thì viết lại quanh một thông số, quy cách hoặc tình huống có căn cứ. Không có căn cứ thì rút ngắn đoạn, không bịa.
- Thêm **cơ chế thay cảm giác**: "chắc chắn", "sang trọng", "chất lượng cao" phải đi cùng lý do (chất liệu, cấu tạo, số).
- Thêm hai quy tắc **nhịp câu** và **đuôi câu treo**, mỗi quy tắc một dòng, có ví dụ máy và người như mẫu hiện có.
- Giữ nguyên các quy tắc về Hupuna, cam kết và giá.

**`task-intro.md`**

- Đổi "Không nói về chính bài và không liệt kê mục lục" thành: được kết mở bài bằng **một** câu dẫn nói trước người đọc sẽ đi qua những phần nào, theo kiểu trang top.
- Mẫu mở bài theo dạng bài, lấy từ seo-skills `intro`:
  - tư vấn hoặc hướng dẫn: vấn đề, vì sao, câu dẫn;
  - định nghĩa: thuật ngữ, nhu cầu, câu dẫn;
  - trang sản phẩm: nhu cầu, quy cách, câu dẫn.
- Độ dài 60–110 từ, câu 8–20 từ.

**`task-refine.md`**

- Bỏ "Không viết lại vì sở thích văn phong".
- Thêm loại sửa `giong_van`, chỉ cho bốn việc:
  - xóa đuôi câu treo;
  - tách câu dài trên 30 từ;
  - thay cụm từ khóa dài lặp bằng tên ngắn (giữ lần xuất hiện cuối của từ khóa phụ như quy tắc hiện có);
  - xóa câu kể chuyện nguồn.
- Các quy tắc cấm đổi số, phủ định, điều kiện giữ nguyên.
- Tối đa 12 sửa như cũ.
- Builder kiểm tra code áp sửa có danh sách `kind` cố định không; nếu có thì thêm `giong_van` vào model và schema.

### 5. Đo trước và sau

Script `apps/writer/scripts/voice_report.py` (chạy tay) nhận đường dẫn file văn bản và in các số sau, kèm tên file, mỗi file một dòng:

- mật độ cụm bán hàng trên 1.000 từ;
- số lần WR-75, WR-76, WR-77, WR-78 bắn;
- độ dài câu trung bình và độ lệch chuẩn;
- số "bạn nên" trên 1.000 từ;
- tỷ lệ đoạn có từ khóa chính nguyên văn.

Cách tính dùng lại logic luật bằng cách gọi `POST /rules/check` nếu tiện; nếu không, viết lại phần đếm đơn giản trong script.

Ba văn bản để so:

1. Bài túi giấy cũ (bản nháp hiện tại trong Mongo).
2. Bài túi giấy viết lại bằng prompt mới, tạo bài mới từ cùng từ khóa và cùng dàn ý.
3. Bài `https://hupuna.com/hop-carton/`.

Kết quả để người dùng đọc so sánh. Số chỉ để tham khảo, người dùng là người quyết định văn có đạt không.

## Kiểm chứng

- `npm test -w @seo/api` và `uv run pytest` trong `apps/writer` đều qua, có test mới cho mỗi luật và cho từng dòng bảng thay.
- `npm run type-check` hoặc `tsc` của API không lỗi.
- Báo cáo đo ở mục 5 có đủ ba văn bản.

## Để builder tự quyết

- Tên hàm, chỗ đặt helper đếm câu, cách tách câu tiếng Việt (dùng lại helper sẵn có trong rules nếu có).
- Bổ sung thêm cụm vào `salesPhrases` và bảng thay, miễn không trái mục "Không được xảy ra".

## Quyết định của người viết thiết kế (cần người dùng xem)

- Số hiệu luật WR-74 đến WR-78, và các ngưỡng ở mục 2.
- Bảng thay chạy tự động, không hỏi từng chỗ, vì bảng nhỏ và bảo thủ.
- WR-05 nới cho một câu dẫn ở mở bài, theo trang top.
