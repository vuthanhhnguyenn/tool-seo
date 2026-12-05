# Thiết kế: Trình soạn dàn ý và bài viết (giai đoạn C)

Ngày 2026-12-05. Người phụ trách: Vũ Thành Nguyên.

## 1. Mục đích

Marketing nhập một cụm từ khóa đã có (từ khóa chính + từ khóa phụ), AI lập dàn ý, người dùng duyệt và sửa dàn ý, AI viết bài, bộ rule chấm, người dùng sửa (tự tay hoặc nhờ AI), duyệt và xuất gói dán vào WordPress/Rank Math.

Đây là bước 7, 10, 11, 12, 13 trong `CLAUDE.md`. Phần nghiên cứu từ khóa giữ nguyên trên menu, chỉ để tham khảo, không nối dữ liệu sang đây. Bước 8–9 (đọc đối thủ) là của người khác, bản này chạy khi chưa có dữ liệu đó.

## 2. Mục tiêu, ngoài phạm vi, điều cấm

**Mục tiêu**
- Ra được một bài chuẩn SEO, mọi thông số truy về catalog, đạt bộ rule hiện có.
- Có điểm dừng bắt buộc để duyệt dàn ý trước khi viết.
- Viết và sửa bằng AI hiện chữ dần như chatbot.
- Trình soạn đầy đủ: sửa tay mọi thứ, ô prompt nhờ AI sửa, so sánh trước/sau, lịch sử phiên bản.
- Tốn ít token nhất có thể mà không giảm chất lượng.
- Đo lại độ chặt của bộ rule.

**Ngoài phạm vi**
- Đọc bài đối thủ, danh sách từ nên có theo đối thủ (chờ module đối thủ).
- Đăng bài, ghi vào WordPress. Tải ảnh lên. Internal link.
- Nhiều người sửa cùng lúc.

**Điều cấm (thất bại dù chạy được)**
- AI bịa thông số, giá, cam kết, chứng nhận (G-01). Câu có số mà không có nguồn.
- Xuất bài khi chưa có người bấm duyệt đúng phiên bản (EX-04).
- Tốn tiền Sonnet cho việc code làm được (đếm ký tự, kiểm từ khóa, đổi HTML).

## 3. Các cách đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| **A. Dịch vụ Python riêng (FastAPI); Nest chuyển tiếp `/writing/*`; Python gọi lại `/rules/check` của Nest (đã chọn)** | Dùng lại bộ rule TypeScript, không đổi tunnel, Vercel | Thêm một tiến trình; chữ hiện dần đi qua 2 lớp chuyển tiếp |
| B. Python chạy tunnel riêng, web gọi thẳng | Ít lớp hơn | Quick Tunnel chỉ một địa chỉ mỗi lần; hai tunnel, hai biến Vercel, dễ hỏng |
| C. Viết lại cả bộ rule bằng Python | Một ngôn ngữ cho phần viết | Hai bản rule lệch nhau, mất nhiều ngày, bỏ phí rule đã đo |

Người dùng chọn A ngày 2026-12-05.

## 4. Quyết định của người dùng

- Viết phần này bằng Python, tham khảo thư viện mã nguồn mở và dùng bộ rule AI có sẵn.
- Dùng **Sonnet 5.5** cho lập dàn ý, viết, sửa.
- Dừng lại cho người duyệt dàn ý trước khi viết.
- Có ô nhập prompt nhờ AI sửa; trình soạn đầy đủ tính năng (thêm, sửa, xóa heading…).
- Có nhiệm vụ đo lại độ chặt của rule.
- Đầu vào là một cụm người dùng tự nhập, không lấy từ lượt nghiên cứu.

## 5. Kiến trúc

```
Trình duyệt ── Next (Vercel) /api/be/writing/* ── tunnel ── Nest :4000 /writing/* ── Python :4100
                                                              │                      │
                                                              └── /rules/check ◄─────┤ (Python gọi lại)
                                                              └── /catalog, /settings◄┘
Python ── Claude Sonnet 5.5 (hhtechapi, kiểu Anthropic, stream)
Python ── SQLite riêng apps/writer/data/writer.db
```

- Python chỉ nghe `127.0.0.1:4100`, kiểm header `x-internal-key` bằng `API_KEY` của Nest.
- Nest kiểm `x-api-key` như mọi route, rồi chuyển tiếp nguyên trạng (cả luồng chữ dần) sang Python kèm `x-user-email`.
- Lớp chuyển tiếp của Next hiện đọc hết câu trả lời và ngắt sau 15 giây: phải sửa để chuyển tiếp luồng `text/event-stream` và cho phép tới 300 giây.
- Judge (AI chấm rule) vẫn chạy trong Nest bằng Haiku như hiện nay. Sonnet chỉ dùng để tạo và sửa nội dung.

## 6. Luồng

1. **Tạo bài**: form nhập từ khóa chính, từ khóa phụ (mỗi dòng), câu hỏi khách hay hỏi (tùy chọn), nhóm sản phẩm, ý định (mặc định Commercial), kiểu trang (blog/sản phẩm, mặc định blog), ghi chú. Cảnh báo nếu hupuna.com đã có bài tiêu đề gần giống (bước 7).
2. **Lập dàn ý**: Python lấy catalog của nhóm, thông tin công ty, tạo nguồn; gọi Sonnet trả JSON dàn ý; chấm bằng `/rules/check-outline` (code trước, judge khi code đạt); lỗi thì gửi lỗi cho AI sửa, tối đa 2 lần. Trạng thái `outline_review`.
3. **Duyệt dàn ý**: người dùng sửa tay hoặc nhờ AI; bấm "Duyệt dàn ý và viết".
4. **Viết**: viết mở bài rồi từng mục, mỗi mục một lần gọi, chữ hiện dần. Câu có dữ kiện mang dấu nguồn `⟦SP-12⟧`; Python tách dấu thành `claims`. Xong thì chấm `/rules/check` (code → judge); mục lỗi được viết lại riêng, tối đa 2 vòng. Trạng thái `draft`.
5. **Sửa bài**: sửa tay (tự lưu), bôi đen nhờ AI, sửa từng lỗi rule, tự sửa toàn bài, khôi phục phiên bản. Mỗi lần sửa chạy lại rule code; judge chạy khi người dùng bấm "Chấm lại" hoặc trước khi duyệt (EX-03).
6. **Duyệt và xuất**: chỉ bật nút duyệt khi không còn lỗi H và lỗi B đã sửa hoặc được bỏ qua kèm lý do. Duyệt gắn với một phiên bản; sửa sau khi duyệt thì mất duyệt. Xuất gói đủ EX-07.

## 7. Dữ liệu và hợp đồng

- Nguồn: mỗi sản phẩm của nhóm là một nguồn `SP-<id>` gồm tên, thuộc tính, 600 ký tự đầu của mô tả (đã bỏ thẻ); thông tin công ty là nguồn `CTY`. Tất cả `internal: true`.
- Kiểu `Outline`, `ArticleDraft`, `OutlineBrief`, `SourceRecord`, `RuleReport` giữ đúng như `packages/shared/src/rules.schema.ts` để gửi thẳng cho `/rules/check`.
- Một file mẫu JSON chung được cả test Python và test TypeScript kiểm, để hai bên không lệch.
- Bài lưu theo phiên bản: mỗi lần lưu dàn ý hoặc bài là một phiên bản mới, ghi ai tạo (AI/người) và lý do. Kết quả AI gốc luôn còn trong lịch sử (theo quy ước `Editable` của dự án).
- Mỗi lần gọi AI ghi một dòng nhật ký: tác vụ, model, phiên bản prompt, token vào/ra/đọc cache, đúng hay lỗi (ME-06).

## 8. Tiết kiệm token

- **Prompt caching**: phần cố định đặt trước (quy tắc viết, thông tin công ty, nguồn), đánh dấu `cache_control`. Chưa kiểm được hhtechapi có hỗ trợ không (đang lỗi 503 ngày 2026-12-05): kế hoạch có bước kiểm và ghi lại số token đọc cache.
- Viết từng mục chỉ gửi dàn ý rút gọn (danh sách heading) và đúng nguồn của mục đó.
- Sửa bằng AI chỉ gửi đoạn được chọn và mục chứa nó.
- Code chấm trước; judge chỉ chạy khi code đạt; chỉ viết lại mục có lỗi.
- Giới hạn `max_tokens` theo số chữ dự kiến của mục.
- Judge giữ Haiku.

## 9. Trình soạn: tính năng

**Danh sách bài**: tìm theo từ khóa, lọc trạng thái (Dàn ý chờ duyệt / Đang viết / Bản nháp / Đã duyệt), nhân bản, xóa (hỏi trước).

**Dàn ý**
- Chọn 1 trong 3 tiêu đề hoặc tự sửa; meta có bộ đếm 120–160 ký tự; slug.
- Cây heading: thêm, sửa, xóa, nhân bản, lên/xuống (và kéo thả), đổi H2/H3.
- Mỗi mục: mục tiêu (chỉ dẫn cho AI), từ khóa phụ gán cho mục, nguồn sản phẩm dùng, số chữ dự kiến.
- AI viết lại một mục; ô prompt cho cả dàn ý hoặc một mục; kết quả AI hiện trước/sau để Nhận/Bỏ.
- FAQ: thêm, sửa, xóa.
- Bảng rule dàn ý; nút duyệt.

**Bài viết**
- Chữ hiện dần khi viết; viết lại một mục.
- Sửa tay từng mục (markdown đơn giản: đoạn, danh sách, in đậm); tự lưu.
- Bôi đen đoạn văn: Ngắn lại, Dài hơn, Dễ hiểu hơn, Tự nhiên hơn, hoặc tự gõ yêu cầu; kết quả hiện trước/sau để Nhận/Bỏ.
- Bảng SEO trực tiếp (code, không tốn token): độ dài tiêu đề, từ khóa ở đầu tiêu đề, meta, từ khóa ở mở bài và kết bài, số H1, thứ bậc heading, số chữ, mật độ từ khóa.
- Danh sách lỗi rule gắn với mục; "AI sửa lỗi này"; "Tự sửa tất cả"; "Bỏ qua kèm lý do" cho lỗi mức B/W.
- Lịch sử phiên bản: xem, khôi phục.

**Xuất**: HTML sạch (chỉ thẻ EX-05), tiêu đề SEO, meta, slug, focus keyword, từ khóa phụ, FAQ, gợi ý ảnh cần chụp kèm alt (EX-02); nút Copy cho từng phần; tải file `.html`.

## 10. Đo độ chặt của rule

- Hiện 31 rule judge, mới có bộ mẫu cho 5 (WR-12, WR-36, WR-42, WR-43, WR-44).
- Soạn bộ mẫu cho 26 rule còn lại: mỗi rule ≥ 5 mẫu vi phạm, ≥ 5 mẫu sạch, tiếng Việt thật về sản phẩm bao bì.
- Chạy `npm run judge:eval -w @seo/api`; rule dưới 90%: sửa prompt judge; rule B/W có thể hạ mức; rule H chỉ được sửa prompt (ME-07).
- Sau khi viết được bài thật: chấm 3 bài, ghi lỗi lọt và lỗi bắt nhầm, mỗi lỗi lọt dẫn tới rule mới hoặc mẫu judge mới (ME-03).

## 11. Còn mở

- hhtechapi lỗi thì phần viết báo lỗi rõ ràng; chưa có model dự phòng cho Sonnet.
- Prompt caching và stream qua hhtechapi chưa kiểm được.
- Thời gian tối đa của hàm Vercel gói Hobby cho luồng chữ dần: đặt 300 giây, phải kiểm khi deploy.
- Bài mẫu giọng văn (WR-51) chưa có: rule đó chỉ cảnh báo.

## 12. Bổ sung: tùy chọn giọng văn và khung bài (người dùng duyệt 2026-12-05)

Người dùng muốn chỉnh sâu hơn trước khi AI lập dàn ý. Đã chọn: giọng văn mẫu sẵn kèm ô tự mô tả; số H2 và bật/tắt H3; độ dài bài.

**Cách đã cân nhắc cho giọng văn:** mẫu sẵn + ô mô tả (chọn: rẻ token, đủ dùng); dán bài mẫu để AI bắt chước (sát giọng hơn, tốn token mỗi lần gọi); cả hai kèm lưu giọng riêng (thêm khoảng một task).

**Tùy chọn của một bài** (`style`, lưu cùng bài, sửa được trước khi tạo lại dàn ý):
- `tone`: `tu_van` (mặc định), `chuyen_gia`, `than_thien`, `thuyet_phuc`. "Thuyết phục" nhấn lợi ích có số liệu từ catalog, không từ tuyệt đối, chỉ kêu gọi liên hệ khi đã có kênh liên hệ (thay cho "ngắn gọn bán hàng" vì giọng bán hàng dễ vi phạm rule). Mô tả từng giọng nằm trong `apps/writer/prompts/tones.md`.
- `toneNote`: mô tả thêm, tối đa 300 ký tự, được coi là dữ liệu (G-12).
- `h2Count`: 4 đến 8, hoặc để AI quyết (mặc định).
- `allowH3`: mặc định bật.
- `targetWords`: 800, 1200 (mặc định), 1800, hoặc tự nhập 500 đến 3000.

**Ràng buộc:** xưng "Hupuna"/"bạn" không đổi; giọng nào cũng qua bộ rule và không được bịa số liệu. Rule thắng ô tự mô tả; form ghi "Yêu cầu trái quy tắc sẽ bị bỏ qua".

**Cảnh báo trên form:** khi `targetWords / h2Count` dưới 120 từ mỗi H2 (chỉ khi người dùng chọn số H2).

**Độ dài:** độ dài người dùng chọn được ưu tiên; OL-16 (so với độ dài bài đối thủ) hạ xuống mức W.

**Kiểm tra bằng code ở writer** (cộng vào danh sách lỗi của vòng sửa dàn ý): sai số H2 đã chọn; có H3 khi đã tắt; tổng `targetWords` các mục lệch quá 15% so với độ dài chọn. Mức B.
