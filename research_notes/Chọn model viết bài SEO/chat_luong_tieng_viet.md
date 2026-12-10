# Chất lượng viết tiếng Việt của các LLM (blog SEO ~1500 từ, bao bì)

Ghi chú ngày 2026-12-10. Kết luận chính: không tìm thấy benchmark độc lập nào đo văn phong tiếng Việt cho hầu hết model trong danh sách. Bảng so sánh theo từng model dưới đây chủ yếu dựa vào dữ liệu đo của chính dự án. Phần còn lại ghi "không tìm thấy".

## Benchmark hoặc đánh giá độc lập nào có về tiếng Việt cho các model này?

### Takeaway
Không tìm thấy benchmark tiếng Việt công khai nào (VMLU, LMArena tiếng Việt, đánh giá cộng đồng VN) có số liệu cho các model 2026 trong danh sách. Benchmark VN hiện có đo kiến thức/lập luận, không đo độ tự nhiên của văn phong.

### Cited Findings
- VMLU (Zalo AI + JAIST, ra mắt 11/2023) gồm 4 bộ dữ liệu đo kiến thức chung, đọc hiểu, suy luận, hội thoại. Đây là trắc nghiệm, không chấm văn phong viết bài. Không tìm thấy bảng xếp hạng 2026 trong kết quả tìm kiếm — [ACL 2025 VMLU](https://aclanthology.org/2025.acl-long.563)
- VMMU là benchmark đa phương thức tiếng Việt (toán, lý, hóa, sinh, lái xe, IQ), không liên quan chất lượng viết — [arXiv VMMU](https://arxiv.org/html/2508.13680v4)
- Không tìm thấy mục tiếng Việt riêng trên LMArena. Bảng text chung (snapshot không ghi ngày, toàn model 2025) và DataLearner (dữ liệu 05/2026, Opus 4.7 thinking đứng đầu, 1503 điểm) đều không tách tiếng Việt — [LMArena](https://lmarena.ai/leaderboard), [DataLearner](https://www.datalearner.com/en/leaderboards/external/text-generation)
- SiliconFlow (bài của nhà cung cấp, không rõ phương pháp) xếp Qwen3-235B-A22B, Llama-3.1-8B-Instruct, Qwen3-8B là top 3 mô hình mã nguồn mở cho tiếng Việt 2026. Đây là bài quảng bá, không dùng làm bằng chứng độc lập; các model này cũng không nằm trong danh sách cần so — [SiliconFlow](https://www.siliconflow.com/articles/best-open-source-llm-for-vietnamese)
- Braintrust eval (09/2026, tiếng Anh, không phải tiếng Việt): Opus 5.5 đạt writing quality 84.4%, GPT-6 Luna 83.8% (khoảng $0.011 / 100 phản hồi). Chỉ tham khảo chất lượng viết chung — [Braintrust](https://www.braintrust.dev/evals/opus-55-vs-gpt-6)
- PageOptimizer Pro thử 13 model viết SEO (tiếng Anh, nhà cung cấp công cụ SEO có lợi ích thương mại), không đo tiếng Việt — [PageOptimizer Pro](https://pageoptimizer.pro/blog/we-analyzed-9-major-llms-heres-which-llm-is-best-for-seo)
- Có bài so sánh tiếng Việt Haiku 5.5 vs GPT-6 Luna (DataCamp) và Haiku 5.5 vs GPT-6.1 Sol (Viblo), nhưng phần đọc được chỉ nói về giá/benchmark/tác vụ, không thấy đánh giá văn phong tiếng Việt — [DataCamp](https://www.datacamp.com/vi/blog/claude-haiku-5-5-vs-gpt-6-luna), [Viblo](https://viblo.asia/p/claude-haiku-55-vs-gpt-61-sol-gia-re-hon-20-lan-nhung-chi-phi-moi-tac-vu-thi-AoJe8jXD41j)
- Một trang YouMind liệt kê điểm viết cho Gemini 4 Argon (81.72) và GPT-6 Astra (86.80), nhưng không rõ phương pháp, và nguồn khác nhắc tên "Gemini 4 Carbon", nên số liệu không đáng tin — [YouMind](https://youmind.com/vi-VN/models)

### Inferences
- Vì không có thang đo tiếng Việt độc lập, phép thử đáng tin nhất vẫn là chạy cùng một brief bài bao bì và chấm tay (hoặc quét tự động CJK, từ sáo rỗng). Dữ liệu của dự án đã là loại bằng chứng này.

### Gaps
- Không có điểm VMLU hay LMArena tiếng Việt cho: Sonnet/Opus 5.5, GPT-6.x, GPT-5.6 Terra, Gemini 3.6-4, Grok 4.6/4.7, DeepSeek V4.x, GLM 5.2/5.3, Kimi K3, Qwen3 Coder Plus. Không tìm thấy, không suy đoán.
- Chưa mở trực tiếp trang bảng xếp hạng VMLU của Zalo; có thể có dữ liệu mà công cụ tìm kiếm không trả về.

## Model nào hay chèn ký tự CJK hoặc viết kiểu dịch máy khi viết tiếng Việt?

### Takeaway
Tài liệu công khai chỉ xác nhận hiện tượng chèn chữ Hán lạ ở họ DeepSeek V3.x và Qwen3 (2025, chủ yếu khi viết code). Không có nguồn nào nói riêng về tiếng Việt hay về các phiên bản mới. Bằng chứng mạnh nhất cho dự án là dữ liệu đo nội bộ.

### Cited Findings
- Báo cáo 08/2025: DeepSeek V3.1 chèn ký tự "极" ngẫu nhiên; DeepSeek V3 0324 và Qwen3 (235B A22B Instruct 2507, Coder 30B A3B) có triệu chứng tương tự; GLM 4.5 dường như không bị — [unwire.hk](https://unwire.hk/2025/08/26/deepseek-v3-coding-bug-chinese-character-issue/ai/)
- Giải thích nguyên nhân là dữ liệu huấn luyện lọc chưa sạch (suy đoán của blog, không phải xác nhận của hãng) — [besthub.dev](https://besthub.dev/articles/why-deepseek-v3-1-randomly-inserts-the-chinese-character-token-bug-explained-650101e8eb03)
- Lỗi xuất hiện trên nhiều host (local, Fireworks), nên nằm ở model chứ không phải nhà cung cấp — [36Kr](https://eu.36kr.com/en/p/3440679659148681)
- Không tìm thấy báo cáo nào về Kimi hay về việc rò CJK trong output tiếng Việt.
- Dữ liệu đo của dự án (nguồn nội bộ, đo thực tế trên bài tiếng Việt):
  - GPT-6 Luna, reasoning medium: sạch, không CJK. Tắt reasoning: có chèn CJK.
  - Claude Haiku 5.5: sạch.
  - Qwen3.8-max: sạch.
  - Qwen3.7-plus: nhiều sáo rỗng.
  - MiMo: rò thẻ tool_call.
  - Gemini qua một gateway: hay trả JSON sai cấu trúc (có thể là lỗi gateway, không chắc là lỗi model).

### Inferences
- Họ Qwen/DeepSeek có tiền sử CJK nhưng Qwen3.8-max sạch trong đo của dự án, nên không nên loại cả họ theo lịch sử. Cần quét CJK tự động trên đầu ra của mỗi ứng viên.
- Với Luna, chèn CJK phụ thuộc vào bật/tắt reasoning (chỉ từ dữ liệu nội bộ, một cấu hình đo).

### Gaps
- Không có dữ liệu CJK/dịch máy cho: GLM 5.x, Kimi K3, DeepSeek V4.x, Qwen3 Coder Plus, Grok, Gemini 3.x/4, GPT-6.x Sol/Astra, GPT-5.6 Terra, Sonnet/Opus 5.5.

## Model nào được khen/chê khi viết nội dung SEO tiếng Việt?

### Takeaway
Không tìm thấy đánh giá độc lập nào về viết SEO tiếng Việt cho các model này. Các bài tiếng Việt tìm được là tổng hợp công cụ chung hoặc hướng dẫn tự thử.

### Cited Findings
- Quantrimang và GEARVN khuyên tự thử từng model trên tác vụ thật vì model giỏi coding chưa chắc hợp với tiếng Việt, và không nên so điểm khi harness/tiêu chí khác nhau — [Quantrimang](https://quantrimang.com/cach-chon-mo-hinh-ai-218381), [GEARVN](https://gearvn.com/blogs/cong-nghe/best-local-llm)
- Một hướng dẫn khu vực Đông Nam Á (kiểm tra 06/2026, trước các model mới) nói Gemini mạnh hơn cho một số ngôn ngữ châu Á, nhưng không nhắc tiếng Việt — [ai-comparison.pages.dev](https://ai-comparison.pages.dev/comparisons/best-ai-for-writing.html)

### Inferences
- Chưa có cơ sở xếp hạng model theo SEO tiếng Việt từ nguồn công khai.

### Gaps
- Không có khen/chê cụ thể cho model nào trong danh sách khi viết SEO tiếng Việt.

## Bảng tổng hợp theo model

| Model | Bằng chứng tiếng Việt độc lập | Dữ liệu đo của dự án |
|---|---|---|
| Claude Sonnet 5.5, Opus 5.5 | Không tìm thấy (Opus 5.5 có điểm writing tiếng Anh 84.4% ở Braintrust) | Chưa đo |
| Claude Haiku 5.5 | Không tìm thấy | Sạch |
| GPT-6 Luna | Không tìm thấy (writing tiếng Anh 83.8%) | Reasoning medium: sạch; tắt reasoning: chèn CJK |
| GPT-6/6.1/6.2 Sol, GPT-5.6 Terra, GPT-6.2 Astra | Không tìm thấy (Astra 86.80 trên YouMind, nguồn không đáng tin) | Chưa đo |
| Gemini 3.6/3.7/3.8 Flash, Gemini 4 Argon | Không tìm thấy | Qua gateway hay trả JSON sai cấu trúc |
| Grok 4.6/4.7 | Không tìm thấy | Chưa đo |
| DeepSeek V4.1 Flash / V4 Pro | Không tìm thấy (họ V3.x từng chèn "极", 2025) | Chưa đo |
| GLM 5.2 / 5.3 Flash | Không tìm thấy (GLM 4.5 không bị lỗi CJK, 2025) | Chưa đo |
| Kimi K3 | Không tìm thấy | Chưa đo |
| Qwen3 Coder Plus | Không tìm thấy (Qwen3 2025 có chèn CJK khi code) | Chưa đo; Qwen3.8-max sạch, Qwen3.7-plus nhiều sáo rỗng |
| MiMo (không trong danh sách) | Không tìm thấy | Rò thẻ tool_call |
