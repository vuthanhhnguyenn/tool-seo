# Thiết kế: Nghiên cứu từ khóa nhanh hơn và nối sang nghiên cứu đối thủ

Ngày 2026-12-05. Trạng thái: đã duyệt 2026-12-05, bố cục UI chọn A (nhóm bên trái, từ khóa bên phải).

Nối tiếp `2026-12-04-keyword-research-design.md`. Chỗ nào khác nhau thì làm theo tài liệu này.

## 1. Mục đích

- Người dùng nhập từ gốc và thấy cụm dự kiến sớm, không phải đợi tra Google xong.
- Bước tra Google ngắn hơn và tốn ít điểm hơn.
- Từ khóa thêm vào giống cách người thật tìm kiếm.
- Người làm nghiên cứu đối thủ chọn cụm từ kết quả nghiên cứu từ khóa, không gõ tay nữa.

## 2. Mục tiêu và ngoài phạm vi

**Mục tiêu**
- Gợi ý Google và DuckDuckGo thành nguồn từ khóa.
- AI (Sonnet 5.5) đề xuất thêm từ còn thiếu, và gộp nhóm trước khi tra.
- Giới hạn tra mỗi lượt chạy tăng từ 20 lên 30.
- Thanh tiến độ theo %.
- Giữ cả từ có lượt tìm 0 hoặc rất thấp, vì vẫn là từ tiềm năng.
- Giao diện nghiên cứu từ khóa dễ dùng hơn (bố cục A: cụm ở cột trái, từ khóa ở bảng phải; thanh % ; cột sắp xếp được; mỗi lúc một nút chính; xuất file, lượt tìm, chạy lại gom vào một menu).
- Một nút hoặc một lượt chọn là tạo được lượt nghiên cứu đối thủ từ một cụm.

**Ngoài phạm vi**
- Đưa kết quả nghiên cứu đối thủ vào phần viết bài (làm ở đợt sau).
- Bỏ hẳn bước tra Google.
- Tra top Google bằng cách cào trực tiếp. Ngoại lệ duy nhất là hai endpoint gợi ý ở mục 6.
- Đổi `ClusterHandoffSchema` hoặc logic bên trong của nghiên cứu đối thủ.

**Coi là thất bại nếu:** cụm gộp sai mà người dùng không phân biệt được từ nào đã được Google kiểm chứng, một lượt chạy tra quá số lượt đã duyệt, hoặc một nguồn gợi ý hỏng làm hỏng cả lượt chạy.

## 3. Số liệu đã đo

| Việc | Thực tế |
|---|---|
| Gợi ý Google, 4 từ thử ngày 05/12 | 0,15–0,23 giây mỗi lượt, 10 gợi ý, 4/4 thành công |
| Gợi ý DuckDuckGo (`kl=vn-vi`) | 0,23–0,38 giây, 7–8 gợi ý, 4/4 thành công |
| Một lượt chạy ngày 04/12, sau khi duyệt 20 lượt | khoảng 64 giây: tra Google 23 giây, 23 câu hỏi AI từng cặp 35 giây, đặt tên cụm 6 giây |
| AI lọc | khoảng 11 giây mỗi lô 30 từ, các lô chạy lần lượt |
| Giới hạn gọi Claude trong code | 30 lượt mỗi phút, quá thì đứng chờ |

Phần chậm nhất sau khi duyệt không phải Google mà là hỏi AI từng cặp một. Tra 30 từ theo cách cũ còn dễ chạm trần 30 lượt gọi mỗi phút.

## 4. Các cách đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| A. Tra Google mọi từ, thêm nguồn gợi ý | Cụm nào cũng có bằng chứng | 30 từ tốn 60 điểm, bước tra gần như không nhanh hơn |
| **B. AI gộp trước, Google kiểm chứng (đã chọn)** | Tra ít lượt hơn, thấy cụm sớm | Từ không tra có thể bị gộp sai |
| C. AI thay hẳn bước tra | Nhanh nhất, không tốn điểm | Mất top 10, thứ hạng Hupuna, danh sách trang đối thủ |

Người dùng chọn B ngày 05/12. Cũng trong ngày đó người dùng chấp nhận gọi thẳng endpoint gợi ý của Google, đã biết Google có thể giới hạn hoặc chặn IP máy chạy BE và đổi định dạng bất cứ lúc nào.

## 5. Chuẩn bị nhánh

Code nghiên cứu từ khóa mới nhất ở `feature/article-writer`, nghiên cứu đối thủ ở `feature/competitor-research`.

- Tạo nhánh `feature/research-pipeline` từ `feature/article-writer`, gộp `feature/competitor-research` vào.
- Xử lý 4 file xung đột: `.gitignore`, `apps/api/.env.example`, `apps/api/src/core/config/env.ts`, `env.spec.ts`.
- Thêm model `cluster` và `judge` cho nhà cung cấp `gemini`, nếu không thì kiểm tra kiểu sẽ lỗi.
- Không sửa, không push nhánh của người làm đối thủ.
- Xong khi test, kiểm tra kiểu, lint và build của cả repo đều qua.

## 6. Nghiên cứu từ khóa: luồng mới

### 6.1. Thu thập

1. **Gợi ý thật.** Với mỗi từ gốc, hỏi 4 câu: từ gốc, `<từ gốc> giá`, `<từ gốc> mua`, `<từ gốc> loại`. Mỗi câu gọi cả hai nguồn, tối đa 4 lượt cùng lúc.
   - Google: `GET https://suggestqueries.google.com/complete/search?client=firefox&hl=vi&gl=VN&ie=utf-8&oe=utf-8&q=…`, đọc phần tử thứ hai.
   - DuckDuckGo: `GET https://duckduckgo.com/ac/?type=list&kl=vn-vi&q=…`, nhận cả dạng `[q, [..]]` và `[{phrase}]`.
   - Timeout 5 giây, thử tối đa 2 lần, kiểm bằng zod, lưu đệm 7 ngày. Một nguồn lỗi thì ghi chú, nguồn kia chạy tiếp. Không bao giờ bịa dữ liệu thay cho lỗi.
2. **Google Ads** (DataForSEO): thêm từ kèm lượt tìm, **không còn bỏ từ dưới 10 lượt**. Tối đa 100 từ, trong đó 50 chỗ dành cho từ 0 lượt hoặc không có số.
3. **AI đề xuất thêm** bằng Sonnet 5.5: một lượt gọi cho cả lượt chạy, tối đa 20 từ. AI được xem danh sách từ đã tìm thấy và chỉ đề xuất chỗ còn thiếu.
4. **Kiểm từ AI.** Hỏi hai nguồn gợi ý bằng chính từ đó. Khớp (một gợi ý trả về trùng từ đó sau khi bỏ dấu, hoặc bắt đầu bằng từ đó) thì đi tiếp như từ thường. Không khớp thì vào "cần xem" với lý do "AI đề xuất, chưa thấy ai gõ", chờ người dùng tick. Chế độ chạy một mạch cũng không tự nhận các từ này.
5. Gộp trùng như hiện nay. Lưu mỗi từ được thấy ở đâu (Google, DuckDuckGo). Thêm nguồn từ `suggest`.
6. **Bỏ** bước lấy "câu hỏi liên quan" qua Geekflare. Dữ liệu cũ nguồn `paa`, `related` vẫn đọc được.

Một lượt chạy 5 từ gốc gọi tối đa khoảng 80 lượt gợi ý.

Luật cho từ AI: giữ KW-01 đến KW-05, thêm: dài 2 đến 8 từ (code), và đúng nhu cầu của từ gốc (prompt, sau đó AI lọc chấm lại). Prompt `kw-expand` viết lại theo hướng "người mua gõ gì", lấy gợi ý thật làm mẫu giọng.

### 6.2. Lọc

Bỏ luật tự loại vì "lượt tìm thấp", kể cả với file Keyword Planner, và AI cũng không được dùng lý do này (dữ liệu cũ vẫn đọc được). Số 0 hiện là "0", không có số hiện là "chưa có số", hai trường hợp này không gộp làm một và không bao giờ tự điền. Lượt chạy cũ không có lại các từ đã bị bỏ, muốn có thì chạy lượt mới.

Giữ các luật và prompt còn lại. Các lô chạy song song (tối đa 4). Gợi ý thật được lọc trong lúc AI đang đề xuất thêm.

### 6.3. Gộp nhóm trước (mới)

Một lượt gọi Sonnet 5.5 trên các từ được giữ (tối đa 150, timeout 90 giây; từ vượt quá nằm ngoài cụm, trạng thái chờ). Trả về các nhóm gồm thành viên, từ đại diện, tên, ý định, lý do, và danh sách từ AI chưa chắc.

| Mã | Luật | Kiểm bằng |
|---|---|---|
| PG-01 | Mỗi từ nằm đúng một nhóm, không thêm hay bớt từ | code |
| PG-02 | Từ đại diện là thành viên; có lượt tìm thì là từ cao nhất | code |
| PG-03 | Tên 1 đến 6 từ, ý định thuộc 4 giá trị | code |
| PG-04 | Hai từ có con số quy cách khác nhau (kích thước, số lớp) mà chung nhóm thì từ không phải đại diện bị đánh "chưa chắc" | code |
| PG-05 | Không gộp hai từ khác ý định (hỏi cách làm và tìm chỗ mua) | prompt |
| G-04 | Lý do đạt chuẩn lý do hiện có | code |

Nhóm dự kiến được lưu và hiện ngay trên web với nhãn "dự kiến", trước khi tốn điểm nào. Nếu bước này lỗi thì quay về cách cũ: tra mọi từ trong hạn mức.

Nhóm dự kiến chỉ để xem, sửa được sau khi kiểm chứng xong (bước kiểm chứng ghi lại các cụm). Trạng thái từng từ vẫn sửa được ở cổng hạn mức: từ bị loại rời nhóm, từ mới được tick tính là "chưa chắc".

### 6.4. Cổng hạn mức

Chỉ cần tra **từ đại diện của mỗi nhóm và các từ chưa chắc**. Trần mỗi lượt chạy: 30 lượt (lượt chạy cũ giữ trần đã lưu). Thứ tự khi vượt trần: từ gốc, đại diện nhóm đông hoặc nhiều lượt tìm, rồi từ chưa chắc. Vẫn phải người dùng đồng ý mới tra.

### 6.5. Kiểm chứng và phân cụm

- So các từ đã tra theo luật cũ, chỉ so với từ đại diện: trùng từ 7 trang thì gộp (cả thành viên đi theo), 4 đến 6 thì AI quyết, từ 3 trở xuống thì tách.
- Từ chưa chắc không trùng từ 4 trang với đại diện nào thì thành cụm riêng.
- Các cặp 4 đến 6 được hỏi **theo lô 8 cặp một lượt gọi**, tối đa 4 lượt cùng lúc. CL-01, CL-02, CL-06 kiểm từng cặp.
- Đặt tên cụm cũng theo lô 8 cụm, vẫn cần 3 URL top 10 làm bằng chứng (CL-05).
- Từ chưa tra giữ trong nhóm của nó và hiện nhãn **"AI đoán"**, không có thứ hạng hay URL. Cụm có đại diện chưa được tra (vượt trần) hiện nhãn "chưa kiểm chứng".

### 6.6. Thanh tiến độ

Lượt chạy lưu thêm phần trăm và một dòng mô tả. Web đang thăm dò lượt chạy nên đọc luôn được.

| Giai đoạn | Mốc |
|---|---|
| Chuẩn bị | gợi ý 0–15, AI đề xuất và kiểm 15–45, lọc 45–70, gộp nhóm 70–100 |
| Sau khi duyệt | tra Google 0–70 (theo số lượt xong, ví dụ "Tra Google 7/12"), so cặp 70–85, đặt tên 85–100 |

### 6.7. Tốc độ mong đợi (ước tính, chưa đo)

| Mốc, một từ gốc | Hiện nay | Mong đợi |
|---|---|---|
| Bấm chạy đến khi thấy cụm | chỉ thấy sau khi duyệt và tra xong | cụm dự kiến trong khoảng 60 giây |
| Bấm duyệt đến khi xong | khoảng 64 giây với 20 lượt | dưới 45 giây với tối đa 15 lượt |

Đoạn trước cổng hạn mức sẽ lâu hơn hiện nay (khoảng 25 giây) vì thêm hai lượt gọi Sonnet. Đo lại bằng một lượt chạy thật sau khi làm xong. Lượt đó tốn điểm Geekflare nên phải hỏi trước.

## 7. Nối sang nghiên cứu đối thủ

API đã có sẵn: `POST /competitors/runs {clusterId}` lấy tên cụm, ý định, từ khóa chính, từ khóa phụ qua handoff. Việc còn thiếu là giao diện.

1. **Trang nghiên cứu từ khóa:** mỗi cụm có nút "Nghiên cứu đối thủ". Bấm thì tạo lượt, chạy bước lấy top Google, chuyển sang `/competitors?run=<id>`. Cụm đã có lượt thì nút thành "Mở nghiên cứu đối thủ".
2. **Trang đối thủ:** thêm lựa chọn "Từ nghiên cứu từ khóa" cạnh "Từ khóa (SERP)" và "Domain": chọn lượt chạy, chọn cụm, bấm chạy. Ô gõ tay vẫn giữ.
3. Từ đại diện đã được tra ở bước phân cụm nên bước lấy top Google bên đối thủ dùng lại bộ nhớ đệm 30 ngày, không tốn điểm.

Phần sửa trong `competitor-dashboard.tsx` giữ nhỏ nhất, logic mới để ở file riêng. Cần báo cho người làm đối thủ.

Từ khóa phụ chuyển sang gồm cả các từ "AI đoán". Hợp đồng handoff không đổi.

## 8. Việc khác

- Sửa dòng "Không scrape Google trực tiếp" trong `CLAUDE.md`: ghi ngoại lệ cho endpoint gợi ý, và vẫn cấm với trang kết quả tìm kiếm.
- Test không gọi API thật. Logic thuần cần test: đọc hai dạng gợi ý, khớp từ AI, PG-01 đến PG-04, chọn từ cần tra, gộp nhóm sau khi tra, phần trăm tiến độ.
- Không thêm thư viện mới.

## 9. Mình tự quyết, bạn xem lại

- "Giới hạn 20 thành 30" là số lượt tra mỗi lượt chạy.
- Nhóm dự kiến chỉ để xem, chưa cho sửa.
- Hỏi thêm ba biến thể "giá", "mua", "loại" cho mỗi từ gốc.
- Từ AI không khớp gợi ý thì chờ tick, kể cả ở chế độ một mạch.
- Tối đa 20 từ AI cho cả lượt chạy, thay vì 20 mỗi từ gốc.
- Nối ở cả hai chỗ: nút bên trang từ khóa và ô chọn bên trang đối thủ.
- Làm theo thứ tự: gộp nhánh, nối hai phần, rồi nâng cấp tốc độ. Phần nối nhỏ nên dùng được sớm.

## 10. Để người làm tự chọn

Tên bảng và cột mới, nơi đặt bộ nhớ đệm gợi ý, cách chia file, kiểu dáng thanh tiến độ theo giao diện hiện có.
