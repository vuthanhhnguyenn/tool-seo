# Độ tin cậy JSON/tool-call và làm theo prompt dài của các model (ghi chú ngày 2026-12-10)

Phạm vi tìm kiếm hẹp (khoảng 9 lượt gọi). Phần lớn model trong danh sách không có số liệu độc lập về JSON/schema/prompt dài. Những gì không có nguồn đều ghi ở Gaps.

## (1) Có benchmark nào đo tool-calling / structured output / instruction following cho các model này?

### Takeaway
Chỉ có một số liệu độc lập tìm được cho nhiều model trong danh sách: Arena Tool Use Index (đo hiệu quả dùng tool trong phiên agent thật, không đo tỷ lệ JSON đúng schema). BFCL, tau-bench, IFBench có trên trang, nhưng không lấy được điểm cho phần lớn model trong danh sách.

### Cited Findings
- Arena Tool Use Index (cập nhật 2026-12-09, 75 model, 2,8 triệu phiên). Hạng và điểm: Claude Sonnet 5 (High) 1.239; Claude Opus 5.5 (Max) 1.238; GPT-6.1 Terra (Max) 1.229; Claude Sonnet 5.5 (Max) 1.223; GPT-6.1 Terra (Medium) 1.210; Claude Opus 5.5 (High) 1.208; GPT-5.6 Sol (xHigh) 1.201; GPT-6 Sol (Max) 1.199; Grok 4.6 (xHigh) 1.197; GPT-6.2 Astra (Max) 1.188; Gemini 3.8 Flash (High) 1.186; GPT-6 Luna (Max) 1.176 (khoảng 0,11 USD/tác vụ). Trang không nêu công thức; chỉ nói điểm được suy ra từ phiên Agent Mode thật. — [Arena Tool Use Index](https://arena.ai/leaderboard/agent/tool-efficiency)
- Một snapshot cũ hơn của Arena (trang model riêng, không rõ ngày): Claude Sonnet 5.5 (High) hạng 23/65 điểm 1.155; Claude Haiku 5.5 (High) hạng 20 điểm 1.162; Sonnet 5.5 (Max) 1.215. Lưu ý: các snapshot này không khớp với snapshot 12-09, nên mức độ giữa Haiku và Sonnet thay đổi theo mức reasoning và theo thời điểm. — [Arena Haiku 5.5](https://arena.ai/leaderboard/agent/tool-efficiency/models/claude-haiku-5.5-high-p4jh), [Arena Sonnet 5.5](https://arena.ai/leaderboard/agent/tool-efficiency/models/claude-sonnet-5.5-high-xmha) (số liệu lấy từ đoạn trích kết quả tìm kiếm, chưa mở từng trang)
- Artificial Analysis IFBench (snapshot, không rõ ngày): Grok 4.3 (medium) 83,3%, Grok 4.20 0309 và MiniMax-M3 82,9%. Không thấy dòng nào cho các model trong danh sách của chúng ta. — [Artificial Analysis IFBench](https://artificialanalysis.ai/evaluations/ifbench)
- tau2-bench qua BenchLM (bên thứ ba, chủ yếu dùng bản telecom của Artificial Analysis): GLM-5.1, Qwen3.6 Plus, Grok 4.3 đạt 97,7%; GPT-5.6 Terra 86,3%. Đây là kết quả tổng hợp lại, không phải nguồn gốc. — [BenchLM tau2](https://benchlm.ai/benchmarks/tau2-bench)
- Epoch AI đánh giá BFCL v4 là "Flawed" (benchmark có vấn đề). — [Epoch AI review](https://epoch.ai/benchmarks/berkeley-function-calling-leaderboard/review)
- Điểm BFCL v4 tìm được chỉ thuộc về model đời cũ (Opus 4.5 77,5%; Sonnet 4.5 73,2% theo bài tổng hợp bên thứ ba, chưa kiểm chứng). — [dailyaiworld](https://dailyaiworld.com/blogs/bfcl-v4-function-calling-accuracy-per-dollar-verdict)

### Inferences
- Arena Tool Use Index cho thấy Claude 5.5 (Sonnet/Opus) và GPT-6.x ở nhóm đầu về dùng tool, nhưng chỉ số này đo thành công của agent, không đo "điền đúng kiểu từng trường". Chỉ nên coi là tín hiệu gián tiếp.
- Gemini 3.8 Flash ở mức khá (hạng 14) trong chỉ số này, mâu thuẫn với trải nghiệm của chúng ta; khác biệt có thể do mô hình (gemini-4-hydrogen qua 9router khác Gemini 3.8 Flash) hoặc do schema dàn ý của chúng ta.

### Gaps
- Không tìm thấy điểm BFCL, tau-bench, IFBench, IFEval hay Vals AI cho: Claude Sonnet/Haiku/Opus 5.5, GPT-6 Luna/Sol, GPT-6.2 Astra, Gemini 3.6/3.7/3.8 Flash, Gemini 4 Argon, Grok 4.6/4.7, DeepSeek V4.1 Flash/V4 Pro, GLM 5.2/5.3 Flash, Kimi K3, Qwen3 Coder Plus. Trang llm-stats và Artificial Analysis không trả số liệu cho các model này khi fetch (llm-stats bị trang xác minh chặn).
- Không có benchmark nào tìm được đo riêng "tỷ lệ output đúng JSON schema" cho các model này.
- Không tìm thấy dữ liệu về prompt hệ thống dài 2-4k token nhiều ràng buộc qua nhiều lượt cho từng model.

## (2) Model nào hay bỏ trường, trả "H2" thay vì số, trả chuỗi rỗng thay vì mảng, hoặc dừng sau khi nghĩ mà không gọi tool?

### Takeaway
Bằng chứng công khai rõ nhất là cho dòng Gemini 3.x Flash: nhiều báo cáo diễn đàn về function call hỏng, dừng không gọi tool, và JSON rỗng khi bật thinking. Kết quả này khớp với dữ liệu thực nghiệm của chúng ta. Với các hãng khác chỉ có tín hiệu rất lẻ.

### Cited Findings
- Gemini 3.8 Flash, chế độ AUTO: có lúc trả `finishReason: MALFORMED_FUNCTION_CALL`, không có `functionCall`, thường không có text, nên vòng agent dừng lặng lẽ. Báo cáo ngày 2026-10-28. Điều kiện: tham số mảng có `items` là object không kiểu cùng `maxItems: 100`; tỷ lệ lỗi 14/20 lượt REST. Giảm thiểu đo được (mỗi cách 20 lượt, 0 lỗi): bỏ `maxItems`; khai báo `items` là string; đặt `functionCallingConfig.mode = "ANY"`. Reporter dùng cách khai báo tham số object tự do thành chuỗi JSON. Một reply ngày 2026-11-16 gợi ý thử `gemini-4-hydrogen`; thread không nói có sửa được hay không. — [Google AI forum](https://discuss.ai.google.dev/t/gemini-3-8-flash-malformed-function-call-when-a-function-argument-is-an-untyped-object-repro-included/196355)
- Gemini 3.8 Flash: tool call bị bỏ khi prompt chứa văn bản kiểu độc thoại ngôi thứ nhất (hồi quy so với 3.5). — [Google AI forum](https://discuss.ai.google.dev/t/gemini-3-8-flash-tool-calls-are-suppressed-when-the-prompt-contains-reflective-first-person-text-regression-vs-3-5/180934) (chỉ đọc tiêu đề từ kết quả tìm kiếm, chưa mở thread)
- Gemini 3.8 Flash bỏ qua `responseJsonSchema` ở Batch API (cùng request hợp lệ ở chế độ đồng bộ). — [Google AI forum](https://discuss.ai.google.dev/t/gemini-3-8-flash-ignores-responsejsonschema-in-batch-api-inline-requests-same-request-is-schema-valid-synchronously/201536) (chỉ đọc tiêu đề)
- Gemini 3 Flash Preview: tham số function call lọt vào text ở hội thoại nhiều lượt; structured output kết hợp thinking config có thể không trả gì; có báo cáo finish reason thành công nhưng chỉ có phần thinking, không có JSON. — các thread trên discuss.ai.google.dev: [leak](https://discuss.ai.google.dev/t/gemini-3-flash-preview-function-call-arguments-leaking-into-text-response-in-multi-turn-conversations/121527), [structured+thinking](https://discuss.ai.google.dev/t/file-search-structured-output-thinkingconfig-nil-response-and-no-grounding-metadata-on-gemini-3/127444) (chỉ từ đoạn trích tìm kiếm)
- Gemini 3.1 Pro không trả được structured output có mảng rỗng khi dùng web search. — [Google AI forum](https://discuss.ai.google.dev/t/gemini-3-1-pro-cant-return-structured-output-with-empty-arrays-when-using-web-search/144000) (chỉ tiêu đề)
- DeepSeek V4 qua OpenCode: request có tool trả 400 (hiện thành "Internal server error"), nghi do backend không gửi lại `reasoning_content`; glm-5.2 trong cùng thiết lập trả 200. — [OpenCode issue 36354](https://github.com/anomalyco/opencode/issues/36354)
- DeepSeek V4 Flash chạy cục bộ: tool call phát ra bên trong khối thinking không bị parse; llama.cpp đã vá. Kết hợp tool với JSON schema output vẫn là trường hợp biên. — [dev.to](https://dev.to/breachprotocol/llamacpp-ships-the-fix-that-lets-deepseek-v4-flash-call-tools-mid-thought-5920) (bài blog, mức tin cậy trung bình)
- Với Claude: Anthropic có `strict: true` cho tool (lấy mẫu ràng buộc theo schema) và `output_config.format` cho JSON output; tài liệu Bedrock/Vertex nhắc cùng cơ chế. Có ví dụ "Claude Haiku 5.5" trong tài liệu Bedrock nhưng chưa xác nhận tuyên bố hỗ trợ. — [Strict tool use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/strict-tool-use), [Bedrock](https://docs.aws.amazon.com/bedrock/latest/userguide/claude-messages-structured-outputs.md)
- Dữ liệu thực nghiệm của chúng ta (không phải nguồn công khai): gemini-4-hydrogen qua combo 9router 3 lần liên tiếp sai schema dàn ý ("H2" thay số, thiếu `level`, '' thay list); Haiku 5.5 một lần trả một mục tiêu đề rỗng; Sonnet 5.5 và Haiku 5.5 qua hhtech gọi tool ổn.

### Inferences
- Lỗi "H2" thay số, thiếu trường, '' thay mảng là kiểu lỗi mà ràng buộc schema (strict/ANY mode) có thể giảm; các báo cáo Gemini cho thấy `mode = ANY` loại hết lỗi trong một thí nghiệm nhỏ. Cần kiểm tra xem gateway 9router có chuyển `tool_choice` sang ANY hay không.
- Mục tiêu đề rỗng của Haiku 5.5 là lỗi ngữ nghĩa, không phải lỗi schema; chỉ validator nội dung (minLength, retry) bắt được, strict mode không chặn.
- Với GPT-6.x, Grok, GLM, Kimi, Qwen: không có báo cáo lỗi nào tìm thấy; điều này không có nghĩa là chúng ổn.

### Gaps
- Không tìm thấy dữ liệu về lỗi trường/kiểu/mảng rỗng cho Claude 5.5, GPT-6.x/5.6, Gemini 4 Argon, Grok 4.6/4.7, GLM 5.2/5.3 Flash, Kimi K3, Qwen3 Coder Plus, DeepSeek V4.1 Flash / V4 Pro (ngoài vài mục ở trên).
- Chưa mở nội dung đầy đủ nhiều thread Google (chỉ tiêu đề/đoạn trích).
- Chưa kiểm chứng "gemini-4-hydrogen"; không thấy tài liệu công khai nào về tên này ngoài một lần nhắc trong thread.

## (3) Model nào cần bật/tắt reasoning để gọi tool ổn định, và hành vi qua gateway Anthropic/OpenAI-compatible (thinking, prompt caching)?

### Takeaway
Có bằng chứng rằng thinking kết hợp tool/structured output gây lỗi ở Gemini 3.x và DeepSeek V4 khi gateway không chuyển tiếp trường reasoning. Không tìm thấy tài liệu về hành vi gateway cho Claude 5.5 qua endpoint tương thích hay prompt caching của các model còn lại.

### Cited Findings
- DeepSeek V4: provider (Tencent Cloud) nói `reasoning_content` của mỗi vòng phải được gửi lại cùng kết quả tool, nếu không lý luận bị suy yếu; OpenCode issue ở trên cho thấy 400 khi không gửi lại. — [Tencent Cloud](https://intl.cloud.tencent.com/jp/document/product/1300/80638), [OpenCode issue](https://github.com/anomalyco/opencode/issues/36354)
- GLM-5: thinking bật mặc định, hỗ trợ interleaved thinking với tool, reasoning trả ở trường `reasoning` riêng. Kimi K2.6 (không phải K3) trả reasoning ở trường `reasoning` và có thể ra JSON đúng schema. — [Together docs](https://docs.together.ai/docs/inference/chat/reasoning)
- Gemini 3 Flash: đa lượt gọi tool song song cần thought signature; thiếu chữ ký gây 400 và có thể mất dữ liệu; báo cáo cho thấy thinking kết hợp function calling lỗi trong khi 2.5 Flash chạy được. — [Google AI forum](https://discuss.ai.google.dev/t/gemini-3-flash-preview-inconsistent-thought-signature-generation-in-parallel-function-calls-causes-400-errors-and-potential-silent-data-loss/118936), [thinking+tools](https://discuss.ai.google.dev/t/model-thoughts-stopped-showing-when-using-function-calling/115163) (từ đoạn trích)
- Claude: JSON output qua `output_config.format` không cần beta header trên endpoint tương thích của Vercel; bản beta cũ chỉ hỗ trợ Sonnet 4.5/Opus 4.1. LiteLLM chỉ liệt kê hỗ trợ native cho Anthropic; không thấy tài liệu xác nhận gateway tùy ý chuyển `strict` nguyên vẹn. — [Vercel AI Gateway](https://vercel.com/docs/ai-gateway/anthropic-compat/structured-outputs), [LiteLLM](https://docs.litellm.ai/docs/anthropic_unified/structured_output)

### Inferences
- Nếu chạy Gemini hoặc DeepSeek qua gateway, cần xác nhận gateway chuyển tiếp thought signature / `reasoning_content`; nếu không, thử tắt thinking hoặc ép tool_choice bắt buộc sẽ ổn định hơn.
- Vì kết quả 9router của chúng ta (Gemini) tệ trong khi hhtech (Claude) ổn, biến số gây nhiễu là gateway chứ không chỉ model; nên thử cùng model qua đường gốc để tách yếu tố.

### Gaps
- Không tìm thấy khuyến nghị bật/tắt reasoning cho: Grok 4.6/4.7, GPT-6.x/5.6, Kimi K3, Qwen3 Coder Plus, Claude 5.5, GLM 5.2/5.3 Flash, Gemini 4 Argon.
- Không tìm thấy dữ liệu hỗ trợ prompt caching qua gateway cho các model này.
- Không tìm thấy bất kỳ đánh giá độc lập nào về việc làm theo prompt hệ thống dài nhiều lượt cho từng model (Vals AI không truy cập được trong lượt tìm kiếm này).
