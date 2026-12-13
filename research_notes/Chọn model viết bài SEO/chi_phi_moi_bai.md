# Chi phí credit mỗi bài SEO qua hhtechapi

## Q1. Chi phí mỗi bài cho cấu hình A-G và số bài với 53.691 credit

### Takeaway
Với số đo thật (37k input / 12k output, Luna), một bài tốn khoảng 140-151 credit nếu chạy toàn Luna. Cấu hình B/E (dàn ý + biên tập Haiku, viết Luna/Sol) tốn khoảng 195-210 credit, tức 255-275 bài. Toàn Sonnet đắt nhất trong nhóm A-F (550-595 credit, 90-97 bài). Cấu hình rẻ nhất có đủ 4 cột giá là toàn Grok 4.6/4.7 (khoảng 102-114 credit, 471-527 bài), nhưng chất lượng và việc tính reasoning của Grok chưa kiểm chứng.

### Cited Findings
- Credit tính theo 1 triệu token; 1.000đ = 1.000 credit; ví dùng chung mọi model; request lỗi không bị tính tiền — [hhtechapi.com](https://hhtechapi.com)
- Khi nguồn upstream hỗ trợ cache, hệ thống tính riêng 4 loại token (input, output, cache read, cache write); nguồn không có cache thì áp giá gộp trong bảng giá — [hhtechapi.com](https://hhtechapi.com)
- Bảng giá (credit/1M token) lấy nguyên từ đề bài. Tỉ lệ cache read/input của Haiku và Sonnet là 0,1 và cache write/input là 1,25 (283/2.835, 3.543/2.835), khớp mẫu cache của Anthropic (đây là suy luận từ tỉ lệ, tôi chưa mở tài liệu Anthropic để xác nhận).

### Giả định (bắt buộc đọc để kiểm lại)
1. 12k output của số đo đã gồm reasoning token (usage của GPT báo gộp). Nếu không gồm, xem Q3.
2. Tách số đo theo vai trò, chia theo ước lượng của tôi, không phải số đo:
   - Dàn ý (O): 1 lượt, 4k in / 1,5k out.
   - Viết (W): ~10 lượt (8-10 mục + FAQ), 23k in / 8k out.
   - Rà soát 3 lượt (10k in / 2,5k out) + biên tập mới (3k in / 1k out) = R: 13k in / 3,5k out.
   - Cộng lại 40k in / 13k out. Lớn hơn số đo 37k/12k một chút vì lượt biên tập là phần mới.
3. Số đo 37k in không đủ lớn để chứa system prompt 3-4k lặp trong ~16 lượt (trung bình chỉ 2,3k/lượt). Vì vậy tôi không dựng cache từ cấu trúc lượt mà lấy một giả định thô: kịch bản "có cache" = 50% input của vai trò W và R nằm trong cache (ghi 3,5k một lần, phần còn lại đọc). Dàn ý (1 lượt) không có cache. Đây là giả định lỏng, nên khoảng thấp-cao chỉ mang tính tham khảo.
4. Kịch bản "không cache" (cao) = toàn bộ input tính giá input.
5. Ô thiếu: Gemini 3.8 Flash và Grok không có giá cache write, tôi dùng giá input thay thế. Gemini 3.8 Flash còn thiếu cache write trong bảng. Giá cache read của Sol 6.2 là 72 (dùng 72; 6 Sol là 144).
6. Giá/1k token = giá/1M chia 1.000. Công thức: chi phí = in(k) x giá_in + out(k) x giá_out; có cache: (in - C) x giá_in + 3,5 x giá_cw + (C - 3,5) x giá_cr + out x giá_out, với C = 50% in.

### Chi phí theo vai trò (credit, không cache / có cache)
| Model | O dàn ý | W viết | R rà+biên tập |
|---|---|---|---|
| Haiku 5.5 | 32,6 | 178,6 / 160,7 | 86,5 / 81,3 |
| Sonnet 5.5 | 65,2 | 357,2 / 321,3 | 172,9 / 162,6 |
| GPT-6 Luna | 16,6 | 90,7 / 81,6 | 43,9 / 41,3 |
| GPT-6.2 Sol | 16,6 | 90,7 / 81,0 | 43,9 / ~41,3 |
| Gemini 3.8 Flash | 20,6* | 136,1 / 120,5 | 66,1* |
| Grok 4.6/4.7 | 12,2 | 67,7 / 59,0 | 33,8 / 30,6 |

*Gemini O và R chỉ tính khi dùng; trong cấu hình F nó chỉ làm vai W. Ví dụ phép tính Luna W không cache: 23 x 1,44 + 8 x 7,2 = 33,12 + 57,6 = 90,72. Có cache: 11,5 x 1,44 + 3,5 x 1,8 + 8 x 0,144 + 57,6 = 16,56 + 6,3 + 1,15 + 57,6 = 81,61.

### Bảng cấu hình (credit/bài; số bài = 53.691 / chi phí, làm tròn xuống)
| Cấu hình | Dàn ý / Viết / Biên tập | Có cache (thấp) | Không cache (cao) | Số bài (cache - không cache) |
|---|---|---|---|---|
| A | Haiku / Haiku / Haiku | 274,6 | 297,7 | 195 - 180 |
| B | Haiku / Luna / Haiku | 195,5 | 209,8 | 274 - 255 |
| C | Sonnet / Luna / Sonnet | 309,4 | 328,9 | 173 - 163 |
| D | Sonnet / Sonnet / Sonnet | 549,1 | 595,4 | 97 - 90 |
| E | Haiku / Sol / Haiku | 194,9 | 209,8 | 275 - 255 |
| F | Haiku / Gemini 3.8 Flash / Haiku | 234,4 | 255,2 | 229 - 210 |
| G1 | toàn Luna | 139,5 | 151,2 | 384 - 355 |
| G2 | toàn Grok 4.6/4.7 | 101,9 | 113,8 | 527 - 471 |

Ghi chú: B và E gần như trùng vì Luna và Sol cùng giá input/output (1.440/7.200); chỉ khác giá cache read của Sol 6.2 (72 so với 144). A (toàn Haiku) đắt hơn B khoảng 40% vì output Haiku đắt gấp ~2 lần Luna. D đắt hơn A gấp đôi. Với G, các model chỉ có giá gộp (DeepSeek V4, Qwen3 Coder Plus, GLM, Kimi) không tính được theo cách này; tôi không có giá in/out riêng cho chúng (xem Gaps).

### Inferences
- Output là phần quyết định chi phí: trong cấu hình B, vai trò Luna W có 8k out = 57,6 trên tổng 90,7 credit (khoảng 64%). Giảm output hoặc chọn model có giá output thấp hiệu quả hơn tối ưu cache.
- Khoảng thấp-cao hẹp (khoảng 6-8%) vì tỉ lệ cache giả định thấp và input chỉ chiếm ~30-40% chi phí. Nếu số đo thật có cache ratio cao hơn, giá thực tế có thể thấp hơn bảng.
- Tiết kiệm lớn nhất khi chuyển vai biên tập/dàn ý từ Sonnet sang Haiku (C so với B: 309-329 so với 195-210) hoặc sang Luna.

### Gaps
- Chưa có số đo token theo từng vai trò; bảng dựa trên cách chia ước lượng.
- Chưa có tỉ lệ cache thực tế (số đo 37k chưa nói rõ có gồm token đã cache hay không).
- Chất lượng viết tiếng Việt của Grok/Gemini/Sol không được đánh giá ở đây.
- Giá in/out/cache của DeepSeek, Qwen, GLM, Kimi không có (chỉ có giá gộp), nên không tính G cho nhóm này. Nếu giả định cùng cơ cấu token với Luna (không chắc), Qwen3 Coder Plus (gộp 360) chỉ bằng khoảng 0,67 giá Luna theo tỉ lệ gộp; đây chỉ là so sánh thô.

## Q2. "Giá gộp" khác gì giá có cache, nên dùng cột nào

### Takeaway
Giá gộp là một đơn giá duy nhất theo credit/1M token, áp khi nguồn không hỗ trợ cache; giá có cache tách 4 loại token. Để ước tính chi phí một bài, dùng cột có cache (input/output/cache read/cache write) vì giá gộp thấp bất thường so với cơ cấu token của bài viết.

### Cited Findings
- Trang chủ nói giá hiển thị là "giá gộp hiện tại theo credit"; khi nguồn có cache thì tính 4 loại token riêng, khi không thì dùng giá gộp trong bảng — [hhtechapi.com](https://hhtechapi.com)
- Trang này không công bố giá cache cụ thể và không giải thích công thức tính giá gộp; bảng giá nằm ở `/portal/#/models` (tải động) — [hhtechapi.com](https://hhtechapi.com)

### Inferences
- Kiểm tra bằng số: Luna gộp 540, trong khi chi phí thực tính theo 4 cột cho bài đo được là khoảng 140-151 credit trên khoảng 49k token, tức khoảng 2.850-3.100 credit/1M token, gấp 5 lần giá gộp. Cùng phép kiểm với Haiku: gộp 1.260 so với ~5.600. Vì vậy giá gộp có vẻ được tính trên cơ cấu token nghiêng nặng về cache read, không phải cơ cấu của tool này (output chiếm ~25% token). Đây là suy luận, hhtechapi không công bố công thức.
- Dùng giá gộp x tổng token sẽ ước thấp chi phí khoảng 5 lần; chỉ nên dùng giá gộp để xếp hạng tương đối giữa các model không có giá chi tiết.

### Gaps
- Không tìm được tài liệu hhtechapi giải thích công thức giá gộp hay điều kiện "nguồn hỗ trợ cache"; cần hỏi hỗ trợ (trang chủ ghi Zalo) hoặc đối chiếu số dư credit sau vài bài chạy thật.
- Không biết route nào của một model có cache và route nào không; tức là không biết bài chạy sẽ bị tính theo cột nào.

## Q3. Reasoning token của GPT tính vào output thế nào

### Takeaway
Theo OpenAI, reasoning token tính vào output token và bị tính ở giá output, không có giá riêng. Với Luna, mỗi 1k reasoning thêm tốn 7,2 credit.

### Cited Findings
- Help center OpenAI: reasoning token là token model dùng nội bộ trước khi trả lời, được tính vào usage output và billing theo giá output — [OpenAI Help](https://help.openai.com/en/articles/4936856); nhân viên OpenAI trên diễn đàn nói tương tự: nằm trong `output_tokens`, chi tiết ở `output_tokens_details.reasoning_tokens`, không có giá reasoning riêng — [OpenAI Community](https://community.openai.com/t/reasoning-tokens-hidden-price-question/1353099)
- Lời khuyên của OpenAI: chừa chỗ cho reasoning khi đặt giới hạn output — [OpenAI Help](https://help.openai.com/en/articles/4936856)
- Một số bài đăng người dùng khẳng định output bị tính gấp nhiều lần (ví dụ 9 lần với GPT-5.6); đây là báo cáo chưa kiểm chứng — [OpenAI Community](https://community.openai.com/t/gpt-5-6-usage-output-tokens-is-9x-actual-generation-re-summed-once-per-reasoning-item-exceeds-max-output-tokens-and-is-what-gets-billed/1386467)
- hhtechapi không đề cập reasoning token; chỉ liệt kê 4 loại token — [hhtechapi.com](https://hhtechapi.com)

### Inferences
- Nếu 12k output trong số đo đã gồm reasoning (giả định 1), bảng ở Q1 đã tính đủ. Nếu 12k chỉ là phần hiển thị, độ nhạy của vai trò Luna: cứ +1k output thêm 7,2 credit (khoảng 5% chi phí toàn Luna); +5k reasoning thêm 36 credit (khoảng +24%); gấp đôi output (12k lên 24k) thêm 86,4 credit (khoảng +57%), tức B còn khoảng 296 credit (khoảng 181 bài).
- Chuyển reasoning từ medium xuống low hoặc minimal giảm đúng phần này; Haiku 5.5 trong bảng không có thông tin về thinking nên không tính.

### Gaps
- Không biết hhtechapi chuyển tiếp `reasoning_tokens` nguyên vẹn hay tính lại; kiểm tra bằng cách so usage log của một bài thật với credit trừ.
- Không có số đo tách reasoning khỏi output hiển thị cho bài thật.
