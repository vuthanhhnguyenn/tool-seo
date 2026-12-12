# Kế hoạch nâng cấp pipeline SEO Hupuna

Ngày 12/12/2026. Người dùng đã chọn hướng C và yêu cầu bắt đầu triển khai. Các ngưỡng dưới đây vẫn là đề xuất cần đo.

**Tiến độ:** Bước 0 (baseline) chưa hoàn tất: chưa có bộ 20 đề, 6 bộ từ khóa và điểm chấm ẩn của Marketing. Đã tạo mẫu điền tại `docs/superpowers/plans/2026-12-12-pipeline-baseline-template.md`; log AI mới ghi thêm thời lượng và token đầu vào/đầu ra. Code bước 4 đã được cập nhật: autocomplete tối đa 15 giây, toàn bộ nguồn bổ sung tối đa 25 giây, 10 lượt fallback Serper mỗi lần nghiên cứu, tối đa 4 request đồng thời và hạ còn 1 khi gặp HTTP 429. Keyword Tool giới hạn 5 seed và lưu kết quả theo từng seed; AI dùng thời gian còn lại. Từ AI không xác minh kịp được giữ ở trạng thái cần xem xét. Typecheck và build BE qua. Chưa gọi API thật nên chưa đo độ trễ hoặc tỷ lệ giữ từ hữu ích. Thao tác cache và provider tùy biến không hỗ trợ hủy vẫn có thể tiếp tục nền sau deadline, nhưng không giữ lượt collect chờ. Bước 1–3 và 5–6 chưa triển khai. Chưa kết luận chất lượng cải thiện trước khi có baseline.

Marketing cần bài viết tiếng Việt đúng thông tin, ít phải sửa và có thể duyệt trong 5–10 phút. Khi thu thập từ khóa, ưu tiên trả kết quả sớm. Giữ bước người duyệt xuất HTML và WordPress chỉ đọc.

## Các hướng đã cân nhắc

| Hướng | Cách làm | Đánh đổi |
|---|---|---|
| A | Kiểm mọi dữ kiện, biên tập nhiều lượt | Nhiều thời gian và chi phí |
| B | Kiểm tối thiểu, biên tập một lượt | Người duyệt xử lý nhiều lỗi hơn |
| C, đã chọn | Kiểm kỹ dữ kiện rủi ro, một lượt biên tập, sửa cục bộ khi cần, phân tích theo loại bài | Cần đo chất lượng và thời gian cùng nhau |

## Lộ trình và điều kiện hoàn thành

### 0. Đo hiện trạng

- Chọn 20 đề bài từ carton, băng keo và màng PE. Bao gồm 5 bài tư vấn, 5 bài sản phẩm, 5 bài nghiên cứu và 5 bài viết lại. Dùng 12 bài để điều chỉnh, giữ riêng 8 bài để so cuối kỳ. Gắn ca thiếu nguồn, số liệu mâu thuẫn, nhiều intent và thiếu giá Hupuna. Thêm 6 bộ từ khóa gồm 1, 3 và 5 seed, mỗi cỡ hai bộ.
- Lưu đầu vào đã loại dữ liệu nhạy cảm, bản chụp nguồn, model, phiên bản prompt, thời gian từng bước, lượt gọi, credit và bản HTML. Chi phí chưa có biểu giá ghi là chưa biết. Dùng cùng dữ liệu và model khi so hai phiên bản. Đo độ trễ dịch vụ thật riêng, tách cache nóng và lạnh.
- Tận dụng apps/api/scripts/judge-eval.ts và mẫu golden để kiểm từng rule. Chấm cả bài riêng theo thang 0–5 mỗi tiêu chí, quy đổi theo trọng số. Marketing chấm ẩn phiên bản, ghi phút sửa thực tế từ lúc mở bản nháp tới khi đủ điều kiện duyệt, trừ thời gian nghỉ.
- Trọng số trên 100 điểm gồm chính xác 25, đúng intent 20, tiếng Việt 15, chiều sâu 15, liên kết 10, onpage 10, thương hiệu 5. Mốc 0 là sai hoặc thiếu, 3 đạt sau chỉnh nhẹ, 5 dùng ngay. Lưu điểm từng bài và lỗi cụ thể. Hoàn thành khi có số liệu gốc để đối chiếu.

### 1. Writer V3 — Kiểm chứng dữ kiện

- Trong apps/writer/writer/research_service.py, kiểm tra URL từng fact thuộc danh sách nguồn và có đoạn đã đọc hỗ trợ đúng số, đơn vị, sản phẩm và điều kiện. Tận dụng sources.py, đọc mỗi URL một lần trong lượt. URL hợp lệ mới chỉ là bước đầu.
- Giá, giao hàng, bảo hành và tuyên bố riêng về Hupuna chỉ lấy từ thông tin doanh nghiệp được cung cấp. Thiếu thì ghi [CẦN BỔ SUNG]. Nguồn ngoài mâu thuẫn hoặc không đọc được thì bỏ số liệu chưa xác minh hoặc đánh dấu cần kiểm tra. Giữ tô vàng thông số kỹ thuật. Lưu liên kết chứng cứ nội bộ theo phiên bản, không tự chèn link vào HTML.
- Rà lại sau biên tập và khi viết lại mục. Nghiệm thu bằng các ca sai đơn vị, nguồn không khớp, thiếu nguồn và thiếu giá. Không có cam kết Hupuna bịa hoặc số rủi ro chưa kiểm chứng được trình bày như đã xác nhận.

### 2. Writer V3 — Phân bổ ý theo mục

- draft_service.py đã truyền mục tiêu và phạm vi các mục khác. Mở rộng dàn ý hiện có trong outline_service.py và task-outline.md để gắn ý chính và mã chứng cứ cho từng H2. Mỗi ý giải thích chi tiết ở một mục, mục khác có thể nhắc ngắn khi cần. Giữ viết song song.
- Dùng phạm vi cũ khi mở dàn ý cũ. Khi người dùng sửa dàn ý, tính lại liên kết bị ảnh hưởng. Nghiệm thu trên bài nhiều intent, đổi thứ tự H2 và viết lại một mục. Kiểm đủ ý bắt buộc, số đoạn lặp giảm, giữ bản người sửa.

### 3. Writer V3 — Biên tập tiếng Việt

- Bổ sung ví dụ ngành bao bì vào writer.md và task-refine.md. Dùng lượt biên tập sẵn có để tìm câu sáo, nhồi từ khóa, lặp ý, thuật ngữ sai và mâu thuẫn giữa các mục. Giữ số liệu có nguồn và ngoại lệ cho thuật ngữ kỹ thuật cần lặp.
- Chỉ đề xuất sửa đoạn còn lỗi, người dùng nhận hoặc bỏ. Nếu biên tập lỗi, giữ bản đã lưu. Giữ lịch sử chỉnh sửa và xác nhận trước khi ghi đè. Nghiệm thu bằng điểm tiếng Việt, số đoạn phải sửa và thời gian sửa trên cùng bộ bài.

### 4. Research V2 — Giới hạn thời gian thu thập

- Trong collect.service.ts và suggest.client.ts, chạy seed chính trước, sau đó mở rộng luân phiên giữa các seed. Thử 5–6 biến thể mỗi seed, tối đa 8–10 từ AI cần xác minh, tối đa 4 truy vấn đồng thời. Tận dụng cache 7 ngày, gộp truy vấn trùng. Giảm đồng thời khi gặp giới hạn nguồn.
- Thử giới hạn chung 15 giây cho cả hai lượt autocomplete, 2–3 giây mỗi yêu cầu trong thời gian còn lại. Hết hạn thì hủy yêu cầu và ngừng xếp thêm, trả phần đã có. Truy vấn chưa kiểm tra giữ trạng thái chưa xác minh. Giữ Serper dự phòng khi Google lỗi, giới hạn theo ngân sách đã duyệt. Không bịa volume.
- Đo thời gian và số từ liên quan duy nhất theo seed. Thử nguồn chậm, lỗi, hết credit. Mục tiêu trung vị thu thập gồm AI và Keyword Tool dưới 30 giây, giữ ít nhất 90% số từ hữu ích so với mốc gốc. Báo riêng thời gian lọc và phân cụm.

### 5. Research V2 — Intent, phân cụm và khoảng trống nội dung

- Dùng mẫu từ khóa đã được marketing chia nhóm để đo các cặp bị gộp hoặc tách sai. Ưu tiên sửa nhóm có intent mơ hồ. Giữ chỉnh sửa tay. Không gọi SERP mới ở bước nghiên cứu từ khóa.
- Tại bước đọc đối thủ đã duyệt, tận dụng page-classifier.service.ts, content-gap-matcher.ts và reference-outline.service.ts. Ghi nhận số trang đọc được, ý phổ biến, ý thiếu và URL làm căn cứ. Phân biệt chủ đề ít xuất hiện với cơ hội thực sự hữu ích cho người mua. Khi ít hơn 3 trang đọc được, đánh dấu độ tin cậy thấp.
- Với bài sản phẩm ưu tiên quy cách và cách chọn, bài tư vấn ưu tiên tình huống, bài nghiên cứu ưu tiên chứng cứ, viết lại đối chiếu thêm bài gốc. Nghiệm thu bằng số cặp phân cụm sai, độ đúng intent và tỷ lệ ý hữu ích được đưa vào dàn ý. Kiểm tra cả luồng nhập thẳng một từ khóa.

### 6. Đối chiếu và quyết định phát hành

- So từng cặp bài trên 8 đề giữ riêng. Báo trung vị, ca chậm nhất, lỗi, credit và chi phí mỗi bài. Mục tiêu trung vị dàn ý trong 60 giây, viết và biên tập bài khoảng 2.000 từ trong 180 giây, marketing sửa tối đa 10 phút. Đo nghiên cứu nguồn riêng và báo cả tổng thời gian đầu cuối.
- Đề xuất chỉ phát hành khi đạt điều kiện dữ kiện ở bước 1, điểm trung bình tăng, độ chính xác và intent không giảm, đạt mục tiêu thời gian và giữ được chỉnh sửa tay. Nếu trượt, giữ phiên bản cũ của phần gây giảm và đo lại. Thiếu đánh giá marketing thì ghi rõ kết quả tạm thời.

## Phụ thuộc và phạm vi

Các quyết định đề xuất sau rà soát, áp dụng cho cả bốn loại bài

- Kiểm mọi số liệu kỹ thuật, thống kê, so sánh định lượng và tuyên bố về Hupuna. Bỏ qua số thứ tự và con số chỉ là tên phân loại như “carton 3 lớp”. Nếu giải thích cấu tạo cụ thể thì kiểm lại dữ kiện.
- Giữ lượt biên tập tự động hiện tại và bản trước biên tập. Các sửa cục bộ sau đó cần người dùng chấp nhận.
- Dùng Serper dự phòng theo yêu cầu đã có trong giới hạn credit miễn phí được xác nhận. Khi chưa xác định được hạn mức miễn phí thì bỏ qua dự phòng có phí. Ghi số lượt nội bộ.
- Người triển khai chuẩn bị bộ mẫu và nhãn dự kiến. Marketing xác nhận nhãn và chấm ẩn phiên bản. Có thể bắt đầu 1 và 4 khi đã lưu đầu ra gốc và số đo kỹ thuật, chờ đánh giá người thật trước khi kết luận chất lượng.

Sau bước 0, phần từ khóa ở bước 4 có thể chạy song song với 1–3. Chốt đầu ra dàn ý bước 2 trước khi nối bước 5. Bước 6 cần đủ hai luồng. Mỗi phần bàn giao kèm so sánh với mốc gốc và ca lỗi tái hiện được.

Giữ kiến trúc NestJS, FastAPI và shared schema hiện có. Không thêm nhà cung cấp, đổi database, tự đăng bài hay xây dashboard mới. Người triển khai chọn cách lưu bộ mẫu, cấu trúc trường tùy chọn tương thích dữ liệu cũ và tinh chỉnh ngưỡng theo kết quả đo. Chạy benchmark dịch vụ thật theo ngân sách được duyệt.
