# Một bài, nhiều intent

Ngày: 2026-12-11. Trạng thái: bản nháp ngắn, chờ duyệt.

## Mục đích

Form "Bài mới" chỉ cho chọn một intent. Người dùng muốn một bài đáp ứng nhiều intent cùng lúc, ví dụ vừa so sánh vừa bán hàng.

## Quyết định của người dùng (2026-12-11)

- Chọn được nhiều intent trong form.
- Hỗ trợ cả hai cách bố cục: **chia khối theo intent** (bài liền mạch, mỗi intent một khối với thứ tự riêng) và **trộn đều** (các ý đan xen trong từng mục). Người dùng chọn cách nào ngay trong form khi có từ hai intent trở lên. Mặc định chia khối (tôi đề xuất: dễ chấm thứ tự H2 và dễ đọc hơn).

## Phạm vi

- Làm: form chọn nhiều intent và cách bố cục; lưu; đưa vào ngữ cảnh gửi AI; prompt dàn ý theo hai cách bố cục; luật chấm thứ tự H2 theo từng khối.
- Không làm: gán intent riêng cho từng từ khóa phụ; tự đoán intent từ từ khóa.

## Thiết kế

### Dữ liệu

- `ArticleCreate.intents: list[Intent]` (1 đến 3 phần tử, không trùng; mặc định `["commercial"]`) và `ArticleCreate.intent_layout: "blocks" | "mixed"` (mặc định `"blocks"`; bỏ qua khi chỉ có một intent).
- Giữ `intent` cũ làm **intent chính = phần tử đầu của `intents`**, để mọi nơi chưa đổi (brief, views, luật cũ) vẫn chạy; bài cũ tự có `intents = [intent]`.
- SQLite writer: thêm cột `intents_json TEXT NOT NULL DEFAULT ''` và `intent_layout TEXT NOT NULL DEFAULT 'blocks'` bằng `ALTER TABLE` có kiểm tra như các cột `style_json`, `facts` hiện có; đọc ra thì `intents_json` rỗng nghĩa là `[intent]`.
- Hợp đồng `ArticleDetail` và schema ở `packages/shared` thêm `intents` và `intentLayout` (tùy chọn khi đọc, để bản cũ vẫn parse).
- Nhân bản bài (`duplicate`) chép cả hai trường mới.

### Intent của từng mục (bổ sung sau khi rà prompt, 2026-12-11)

Người viết từng mục chỉ thấy phạm vi của mục mình (nguyên tắc "mỗi mục chỉ nhận phạm vi của nó"), nên chỉ đưa `intents` vào ngữ cảnh chung là chưa đủ: mục không biết nó thuộc khối so sánh hay khối mua hàng. Vì vậy:

- Mỗi mục của dàn ý có trường `intent` (tùy chọn), do bước lập dàn ý gán, một trong các intent đã chọn. Chỉ có khi bài có từ hai intent; bài một intent không có trường này.
- Gói việc của mục (`section_packet`) có dòng "Ý định của mục này" khi bài nhiều intent. Mở bài dùng intent chính.
- Mục cũ không có `intent` hiểu là intent chính.

### Ngữ cảnh và prompt

- `context.request_data`: dòng "Ý định tìm kiếm" in tất cả intent, kèm cách bố cục, ví dụ "so sánh (commercial) + mua hàng (transactional). Bố cục: chia khối theo intent". Đây là chỗ duy nhất đưa intent vào ngữ cảnh chung (ngoài `brief["intent"]`).
- Các prompt đang rẽ nhánh theo một intent, phải sửa lời chứ không chỉ thêm đoạn:
  - `planner.md`: thứ tự mục theo intent, FAB cho commercial/transactional, "mục giá và cách đặt hàng chỉ khi transactional hoặc commercial", "lỗi thường gặp khi chọn". Các quy tắc này áp theo từng mục (theo `intent` của mục) thay vì theo cả bài. Thêm đoạn bài nhiều ý định:
    - `blocks`: mỗi intent một nhóm mục liền nhau; trong mỗi nhóm theo thứ tự chuẩn của intent đó; nhóm đầu là intent chính.
    - `mixed`: không bắt thứ tự theo intent nào, nhưng mọi intent đã chọn phải có ít nhất một mục thể hiện rõ.
  - `task-outline.md`: mô tả trường `intent` của mục.
  - `task-section.md`: "bài có ý định mua hàng… bài tìm hiểu thì không quảng cáo" đọc intent của mục khi có dòng đó (so sánh: so theo tiêu chí, không chào hàng; mua hàng: đặc điểm, ưu điểm, lợi ích).
  - `task-intro.md`: dùng intent chính; bài nhiều intent thì nêu cả hai nhu cầu trong đoạn ngắn, không hứa điều dàn ý không có.
  - Không đổi `writer.md`, `task-refine/review/edit/section-fix.md` (không rẽ nhánh theo intent).
- Một intent: văn bản gửi AI không đổi.

### Bộ chấm (Nest)

- `outline.type.ts` nhận thêm `intents`, `intentLayout` (tùy chọn, mặc định `[intent]` và `blocks`) và `intent` của mục.
- Luật code mới mức W (dự kiến `OL-27`), chỉ chạy khi có từ hai intent: với `blocks` các mục cùng intent phải liền nhau; mỗi intent đã chọn có ít nhất một mục; `intent` của mục phải thuộc các intent đã chọn. Đây là phần chấm được bằng code nên không dựa vào AI judge.
- Luật `OL-05` (AI judge, thứ tự H2 theo intent): với `blocks` chấm thứ tự trong từng khối (mục gom theo `intent`, khối đầu là intent chính); với `mixed` không chấm thứ tự. Câu hỏi gửi cho judge nhúng `intents`, bố cục và `intent` của từng mục; văn bản luật trong `rule-registry.ts` đổi theo.
- Writer gọi `/rules/check-outline` gửi thêm các trường này.

### Giao diện

- Form "Bài mới": thay ô chọn một intent bằng các ô tick (tối đa 3). Phải tick ít nhất một. Khi tick từ hai ô trở lên, hiện lựa chọn "Bố cục: Chia khối theo intent / Trộn đều".
- Từ nghiên cứu từ khóa sang: nếu các cụm đã chọn có nhiều intent thì tick sẵn tất cả (thay vì để trống như bản đang làm).
- Bài đã tạo: hiện các intent ở phần tóm tắt bài (cùng chỗ đang hiện intent).

## Ràng buộc

- Không thêm thư viện. Bài và dữ liệu cũ không đổi hành vi.
- Test: schema, migration SQLite, ngữ cảnh gửi AI, gói việc của mục, luật chấm theo hai bố cục, form tick nhiều. Chất lượng prompt kiểm bằng một lần chạy thật, đọc từng khối của bài (không có câu bán hàng trong khối so sánh).

## Để người làm tự quyết

- Chữ hiển thị tên intent (dùng nhãn `INTENT` sẵn có).
- Cách đặt hai trường vào các hàm `brief`/`views` hiện có.
