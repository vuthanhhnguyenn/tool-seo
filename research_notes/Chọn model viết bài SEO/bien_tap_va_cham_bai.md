# Chọn model cho biên tập cả bài dài tiếng Việt và chấm bài kiểu LLM-as-judge (ghi chú ngày 2026-12-10)

Phạm vi nghiên cứu hẹp: chỉ khoảng 6 lượt tra cứu. Không tìm được bằng chứng trực tiếp cho độ chính xác trích nguyên văn (quote exactness), RULER, MRCR, FACTS, JudgeBench, RewardBench của các model trong danh sách. Phần nào không có nguồn thì ghi vào Gaps, không suy đoán.

## Benchmark nào đo long-context retrieval, faithfulness/hallucination và độ tin cậy judge cho các model này?

### Takeaway
Chỉ có hai bảng số liệu đọc được cho nhóm model này: Vectara hallucination leaderboard (faithfulness khi tóm tắt, cập nhật 2026-11-30) và AA-LCR của Artificial Analysis (long-context reasoning, chỉ thấy vài model). Về độ tin cậy judge chỉ có các nghiên cứu phương pháp luận chung, không có bảng xếp hạng theo model.

### Cited Findings
- Vectara leaderboard (HHEM, đo tần suất model thêm thông tin sai khi tóm tắt một tài liệu cho trước; thấp hơn là tốt hơn), bản cập nhật 2026-11-30, các model trong danh sách của bạn: claude-opus-5-5 9.9%; gpt-6-sol 6.5%; gpt-6-astra 8.7%; gpt-5.6-sol 12.4%; gemini-4-argon 12.1%; DeepSeek-V4-Flash 6.4%; DeepSeek-V4-Pro 8.6%; DeepSeek-V4.1-Flash 4.2%; GLM-5.2 9.7%; GLM-5.3-Flash 8.5%; gemini-3.1-flash-lite-preview 8.2%; gemini-3-flash-preview 13.5%; grok-4-1-fast-reasoning 19.2% (non-reasoning 17.8%). Nguồn: [Vectara README](https://raw.githubusercontent.com/vectara/hallucination-leaderboard/main/README.md) (đọc qua WebFetch, đã tóm tắt).
- Cùng bảng đó chỉ có Haiku 4.5 (9.8%), Sonnet 4/4.5/4.6; không có Sonnet 5.x, Haiku 5.x, Kimi K3 (chỉ K2 tới K2.6). Nguồn: [Vectara README](https://raw.githubusercontent.com/vectara/hallucination-leaderboard/main/README.md)
- Vectara đo trên tóm tắt tài liệu cho sẵn, nên không phản ánh trực tiếp việc biên tập hay trích dẫn nguyên văn. Phương pháp và FaithJudge đi kèm: [Vectara blog](https://www.vectara.com/blog/introducing-the-next-generation-of-vectaras-hallucination-leaderboard), [arXiv 2505.04847](https://arxiv.org/abs/2505.04847v2)
- AA-LCR (100 câu hỏi, tài liệu khoảng 100k token): trang đánh giá phiên bản v1.1 cho Kimi K3 (Max) 88.7%, Step 5 Preview 88.3%, Kimi K3.1 Pro 86.3%. Không thấy điểm của các model khác trong danh sách. Một lượt tìm kiếm khác nêu Claude Fable 5.1 đạt 85.3% (Max), nhưng WebFetch trang đó không xác nhận, nên coi là chưa kiểm chứng. Nguồn: [AA-LCR](https://artificialanalysis.ai/evaluations/artificial-analysis-long-context-reasoning), [thông báo AA-LCR](https://artificialanalysis.ai/articles/announcing-aa-lcr)
- Về judge: không có leaderboard chuẩn cho độ đồng thuận judge với người; các nghiên cứu dùng benchmark và metric khác nhau. Nghiên cứu 21 judge (2026-06) báo kappa luôn thấp hơn exact-match agreement và thứ hạng judge đổi tới 14 bậc giữa các benchmark ([arXiv 2606.19544](https://arxiv.org/pdf/2606.19544)). Thang chấm 0-5 cho agreement cao nhất, 0-10 kém nhất ([arXiv 2601.03444](https://arxiv.org/pdf/2601.03444)). Judge không có đáp án tham chiếu đúng thì đồng thuận với người giảm mạnh, có tham chiếu thì phục hồi phần lớn ([arXiv 2503.05061](https://arxiv.org/html/2503.05061v2)). Phân tầng judge theo kappa so với mức đồng thuận người-người: [Judge's Verdict, arXiv 2510.09738](https://arxiv.org/html/2510.09738v1). (Các số trên lấy từ tóm tắt kết quả tìm kiếm, chưa đọc toàn văn.)

### Inferences
- Vectara cho thấy các model rẻ như DeepSeek V4.1 Flash, GLM 5.3 Flash, gpt-6-sol không kém Opus 5.5 về bám sát văn bản nguồn; Grok 4.x kém rõ (17-20%). Đây là suy luận từ tóm tắt, chưa phải bằng chứng cho biên tập tiếng Việt.
- Với judge, khuyến nghị thực tế từ nghiên cứu chung: dùng thang 0-5 hoặc pass/fail theo từng rule, đưa kèm đáp án/tiêu chí tham chiếu, và đo kappa trên mẫu nhỏ do người chấm (khớp với `npm run judge:eval` đã có trong repo).

### Gaps
- Không tìm thấy RULER, MRCR, FACTS, JudgeBench, RewardBench cho bất kỳ model nào trong danh sách.
- Không có điểm Vectara cho Sonnet 5.5, Haiku 5.5, GPT-6 Luna, GPT-6.1/6.2 Sol, GPT-5.6 Terra, Gemini 3.6/3.7/3.8 Flash, Grok 4.6/4.7, Kimi K3, Qwen3 Coder Plus (WebFetch báo không liệt kê hoặc chỉ có bản khác).
- Không có điểm AA-LCR kiểm chứng cho đa số model.
- Không có dữ liệu riêng cho tiếng Việt.

## Model rẻ (Haiku, Luna, Sol, Flash) có đủ cho biên tập, hay cần Sonnet/Opus?

### Takeaway
Không tìm thấy bằng chứng trực tiếp so sánh các model này ở tác vụ biên tập kiểu "trích nguyên văn + thay thế". Chỉ có tín hiệu gián tiếp từ Vectara, không đủ để kết luận.

### Cited Findings
- Xem số Vectara ở mục trên: model giá rẻ (DeepSeek V4.1 Flash 4.2%, V4 Flash 6.4%, gpt-6-sol 6.5%, GLM-5.3-Flash 8.5%) có tỉ lệ hallucination thấp hơn claude-opus-5-5 (9.9%) trên tác vụ tóm tắt. — [Vectara README](https://raw.githubusercontent.com/vectara/hallucination-leaderboard/main/README.md)

### Inferences
- Giá/độ rẻ không đồng nghĩa với kém về faithfulness, nhưng tác vụ của bạn (trích đúng từng ký tự trong 1500-1900 từ) khác tác vụ Vectara. Cách an toàn: kiểm chứng bằng thử nghiệm riêng, và để code kiểm tra quote có xuất hiện nguyên văn trong bài rồi mới áp (loại đề xuất không khớp, retry). Cách này giảm rủi ro quote sai mà không phụ thuộc model.

### Gaps
- Không có bench công khai về quote exactness / edit-span accuracy; cần tự đo (ví dụ tỉ lệ quote khớp nguyên văn trên 20-30 bài thật).
- Không có dữ liệu giá hoặc độ trễ trong lượt nghiên cứu này.

## Rủi ro: model viết lại cả đoạn thay vì sửa đúng chỗ, hoặc quote sai

### Takeaway
Không tìm được nguồn công khai nào định lượng rủi ro này cho các model đang xét.

### Cited Findings
- Không có finding có nguồn.

### Inferences
- Giảm thiểu bằng thiết kế, không bằng chọn model: ràng buộc schema (quote phải là chuỗi con nguyên văn, giới hạn độ dài thay thế), kiểm tra bằng code trước khi áp, cấm số liệu mới không có trong bài (kiểm bằng regex số/đơn vị so với bài gốc), và dùng bản người duyệt cuối.

### Gaps
- Không có bằng chứng về tần suất quote sai hoặc viết lại quá tay theo từng model; cần thử nghiệm nội bộ.
