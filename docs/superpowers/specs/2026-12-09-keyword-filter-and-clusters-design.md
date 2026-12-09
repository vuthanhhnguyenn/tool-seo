# Lọc từ khóa ít phải duyệt tay, gom cụm theo bài viết

Ngày 2026-12-09. Sửa bước 3 (lọc) và bước 4 (gom cụm) của nghiên cứu từ khóa. Nối tiếp `2026-12-08-keyword-research-free-design.md`.

## Vì sao

Người dùng phải tự giữ hoặc loại hầu hết từ khóa, và cụm ra vụn, thiếu từ. Số liệu từ các lượt gần nhất:

- Lượt #18, #19, #20 có 98 đến 131 trên khoảng 150 từ bị đẩy sang "Cần xem". Khoảng 70% số đó AI nghiêng về "giữ", nhưng giao diện không cho thấy.
- Lượt #20: giữ 129 từ nhưng chỉ 21 từ có cụm; 11 cụm, trong đó 7 cụm chỉ có 1 từ. Gom lại 129 từ thì AI sót 19 id và cả lượt gom bị bỏ.

Nguyên nhân chính:

1. AI lọc không thấy sản phẩm đúng loại. Nhóm "Tất cả sản phẩm" có 204 sản phẩm, code chỉ gửi 120 dòng đầu, toàn hộp carton, không có dòng màng PE nào. Prompt dặn không rõ công ty bán thì chấm thấp, nên điểm rơi vào 0,5 đến 0,6.
2. Từ có điểm dưới 0,7 bị đẩy sang "Cần xem". Điểm AI tự chấm không đáng tin, phần lớn là 0,6.
3. Gom cụm chạy ngay sau lọc và chỉ lấy từ AI đã giữ. Từ người dùng giữ sau đó không vào cụm nào.
4. Prompt gom cụm viết cho thời còn tra Google ("Google sẽ kiểm chứng sau", "phân vân thì tách"), nên cụm vụn và không còn bước nào gộp lại.
5. AI sót một id là cả lượt gom thất bại. Gom 300 từ trong một lần gọi làm việc sót dễ xảy ra.

## Mục tiêu

- Phần lớn từ có quyết định của AI ngay. "Cần xem" chỉ còn từ AI thật sự không biết có đúng loại hàng hay không, từ gốc bị AI loại, và từ AI tự nghĩ ra chưa thấy ai gõ.
- Với từ phải xem, người dùng thấy AI nghiêng bên nào và làm theo AI cho cả danh sách bằng một nút.
- Mỗi cụm là một bài viết nên có. Mọi từ chưa bị loại đều nằm trong một cụm.
- AI sót vài id không làm hỏng cả lượt gom.
- Giữ thêm từ không bắt gom lại từ đầu và không làm mất chỉnh sửa trên cụm.

## Không làm

- Nguồn lượt tìm mới (hiện chỉ Keyword Tool và file CSV).
- Danh sách đối thủ và khu vực giao hàng (dữ liệu, không phải code).
- Báo lỗi khi Redis tắt, thanh cuộn lồng nhau, gộp ba chặng thành một luồng: làm riêng.
- Đổi bước đọc đối thủ hay `ClusterHandoffSchema`.

## Cách làm

Đã cân nhắc ba cách đưa từ vào cụm:

- **A. Gom mọi từ chưa bị loại ngay sau lọc (đề xuất).** Từ "Cần xem" cũng có cụm. Người dùng loại từ nào thì từ đó rời cụm; giữ thì không phải làm gì thêm. Một lần gom, cụm luôn đủ.
- **B. Chỉ gom khi người dùng duyệt xong và bấm nút.** Cụm chính xác hơn với tập từ cuối, nhưng thêm một bước phải nhớ bấm và phải chờ thêm một lượt AI.
- **C. Tự gom lại sau mỗi lần sửa.** Luôn mới, nhưng tốn AI, chậm và dễ đè chỉnh sửa.

Chọn A, kèm một thao tác "Xếp N từ chưa có cụm" cho từ thêm sau (gán vào cụm có sẵn, không gom lại từ đầu).

## Chi tiết

### Bước lọc

- **Sản phẩm gửi cho AI:** sản phẩm của nhóm đã chọn có tên chứa một từ của từ gốc (so không dấu, theo nguyên từ, bỏ các từ chung như "giá", "mua", "loại"), đứng trước; sau đó mới tới các sản phẩm còn lại của nhóm, tới đủ 120 dòng. Không sản phẩm nào khớp thì giữ cách cũ. Với "màng pe", AI phải thấy các dòng "Màng PE khổ 50cm"…
- **Bỏ ngưỡng điểm khi quyết định trạng thái.** AI trả thêm `unsure: boolean`, chỉ đặt `true` khi không biết từ có đúng loại hàng công ty bán hay không. Trạng thái:
  - `unsure` hoặc từ gốc bị AI loại hoặc từ AI tự nghĩ chưa thấy ai gõ → "Cần xem";
  - còn lại theo `keep`.
  - `confidence` vẫn lưu và hiện, không dùng để quyết.
  - Chế độ "AI tự quyết cả từ chưa chắc" giữ nguyên nghĩa: không đẩy sang "Cần xem" vì `unsure`.
- **Lưu gợi ý của AI:** thêm trường `suggestion: 'keep' | 'drop' | null` cho từ khóa. Lượt cũ đọc ra `null`; giao diện suy từ `dropReason` (có lý do loại thì "nên loại", không thì "nên giữ") khi `confidence` khác null.
- **Lô lọc theo thứ tự chữ cái** (không dấu) để các biến thể gần nhau nằm cùng lô, giúp loại trùng biến thể.
- **Prompt lọc:** bỏ câu "không rõ công ty bán thì để thấp"; nói rõ danh sách sản phẩm là tham khảo, từ về loại hàng trong nhóm (kể cả quy cách, ứng dụng, câu hỏi kiến thức về loại hàng đó) là giữ.

### Bước gom cụm

- **Gom từ "keep" và "review"**, sau khi lọc xong (cách A). Từ bị loại rời cụm; cụm còn trống thì ẩn như hiện nay.
- **Prompt gom (viết lại):** mỗi cụm là một bài viết.
  - Gộp các từ cùng loại hàng và cùng ý định, dù khác chữ, khác ứng dụng, khác màu hay quy cách phổ biến.
  - Tách khi khác loại hàng (màng co khác màng PE quấn) hoặc khác ý định (hỏi kiến thức khác hỏi giá hoặc chỗ mua).
  - Bỏ câu về Google.
  - Một từ đứng riêng chỉ khi thật sự không hợp cụm nào.
- **Chia lô:** tối đa 150 từ gom một lần (từ gốc trước, rồi theo lượt tìm). Từ còn lại xếp vào các cụm vừa có theo lô 100 từ, bằng prompt "xếp từ vào cụm có sẵn hoặc mở cụm mới". Không còn giới hạn 300 bỏ dở.
- **Sót id không làm hỏng lượt:** PG-01 vẫn bắt sót và cho AI sửa một lần. Còn sót thì nhận kết quả, các từ sót đi qua lượt "xếp từ vào cụm"; vẫn sót nữa thì để chưa có cụm và ghi chú số từ. Id lạ hoặc nằm hai nhóm vẫn là lỗi chặn.
- **Thao tác mới "Xếp N từ chưa có cụm":** hiện khi có từ chưa bị loại mà không thuộc cụm nào. Gọi cùng lượt "xếp vào cụm có sẵn", không đụng tới cụm, tên hay từ chính người dùng đã sửa. "Phân cụm lại" giữ như cũ (gom lại từ đầu, hỏi trước khi mất chỉnh sửa).
- Thứ tự cụm: theo tổng lượt tìm, rồi theo số từ trong cụm (thay cho thứ tự gần như ngẫu nhiên khi không có lượt tìm).

### Giao diện

- Dòng từ trong "Cần xem" có nhãn "AI: nên giữ" hoặc "AI: nên loại" cạnh lý do.
- Đầu danh sách "Cần xem" có nút "Làm theo gợi ý AI (N)": một yêu cầu `PATCH research/keywords` cho mọi từ có gợi ý. Từ không có gợi ý (AI chưa chấm được) giữ nguyên.
- Trong cụm, từ còn "Cần xem" có nhãn "Cần xem".
- Ô nhập từ gốc bỏ câu về phí Google Ads.

## Tôi tự chốt (người dùng xem lại)

- Cách A thay vì B.
- Thêm cờ `unsure` thay vì chỉ hạ ngưỡng điểm: hạ ngưỡng vẫn dựa trên điểm AI tự chấm, vốn không ổn định.
- Gom rộng theo "một cụm là một bài". Người dùng vẫn tách được bằng cách chuyển từ sang cụm khác.
- 150 từ một lần gom, lô xếp 100 từ.

## Kiểm tra sau khi làm

- Chạy lại seed "màng pe", nhóm "Tất cả sản phẩm": số từ "Cần xem" dưới 25% tổng; mọi từ chưa bị loại có cụm; số cụm một từ không quá một phần ba số cụm.
- Test: chọn sản phẩm theo từ gốc; trạng thái theo `unsure`; gom khi AI sót id; xếp từ chưa có cụm không đổi cụm đã sửa.

## Để builder tự quyết

- Câu chữ prompt, nhãn và ghi chú, theo giọng hiện có.
- Danh sách từ chung bỏ khi so tên sản phẩm (có thể dùng lại `INTENT_WORDS` hoặc danh sách tương tự đã có).

## Đính chính sau khi chạy thật (2026-12-09)

- Nguyên nhân 1 ở trên sai. "Tất cả sản phẩm" không phải toàn bộ catalog: đó là một danh mục của website (204 trên 291 sản phẩm), không chứa nhóm "Màng Pe" (nằm trong "Phụ kiện đóng hàng"). Đổi thứ tự dòng không giúp được.
- Quy tắc đã làm (`apps/api/src/modules/keyword-research/scope.ts`): nhóm đã chọn không có sản phẩm nào gọi đúng tên từ gốc mà phần còn lại của catalog có, thì lọc và sinh biến thể theo cả catalog, kèm ghi chú trong lượt chạy.
- Từ AI tự nghĩ và chưa thấy ai gõ luôn vào "Cần xem", kể cả khi "Lọc lại".
- Kết quả trên lượt #20 (152 từ "màng pe"): giữ 112, cần xem 6, loại 34; mọi từ chưa loại đều có cụm; 14 cụm, không cụm nào một từ.

## Bổ sung 2026-12-09 (người dùng duyệt)

Thay quy tắc "mở rộng khi không khớp tên" ở trên, vì nó sai với "băng dính", "băng keo", "xốp nổ".

- Danh mục "Tất cả sản phẩm" của website được hiểu là **toàn bộ catalog** (mọi nhóm, mọi sản phẩm), kể cả với lượt chạy cũ. Nhóm khác thì chỉ xét nhóm đó và nhóm con. Giao diện nghiên cứu hiện là "Toàn bộ catalog" và chọn sẵn.
- **Sai chính tả, thiếu dấu:**
  - Hai bản chỉ khác dấu gộp làm một, giữ bản đủ dấu hơn dù về sau (trừ từ gốc).
  - AI lọc trả thêm `spelling` (cách viết đúng). Code chỉ nhận sửa nhỏ: cùng con số, khác dấu, khoảng trắng hoặc tối đa 2 chữ cái, không viết lại cả cụm.
  - Bản đúng đã có trong danh sách thì loại bản sai (lý do `sai_chinh_ta`, chuyển lượt tìm sang bản đúng nếu bản đúng chưa có số). Chưa có thì sửa tại chỗ, lý do ghi lại chữ cũ.
  - Không sửa từ gốc người dùng nhập.

## Gom cụm có bước biên tập (2026-12-09, người dùng chọn cách B)

- Gom cụm gồm hai lượt AI: gom nháp, rồi một lượt "biên tập viên SEO" đọc cả bản nháp, gộp cụm trùng bài, chuyển từ xếp nhầm, sửa ý định, ghi phân tích vào "Ghi chú" của lượt chạy. Prompt: `cl-group.md`, `cl-refine.md`.
- Cả hai lượt và bước xếp từ vào cụm dùng bậc model mới `plan` (`OPENCODE_MODEL_PLAN`, mặc định `qwen3.8-max`, tắt thinking). Chọn sau khi so sánh Haiku 5.5, GLM-5.3, Qwen3.8-max trên cùng 137 từ: 15, 12 và 8 cụm.
- Bản biên tập chỉ được dùng khi phủ ít nhất 80% số từ; id lạ hoặc lặp bị bỏ, từ bị sót đi qua bước xếp từ. Lỗi hoặc làm mất nhiều từ thì dùng bản nháp và ghi chú.
- Kết quả trên lượt #20: 9 cụm cho 137 từ, mọi từ đều có cụm, khoảng 2 phút cho cả bước gom.

