# Web: luồng Viết bài dễ dùng, trang Website có dữ liệu, màu trạng thái, nút Trợ lý

Ngày: 2026-12-12. Phạm vi: `apps/web` (trừ chức năng của `/competitors`). Chạy song song với plan backend `2026-12-12-backend-research-flag-assistant.md`; làm đúng HỢP ĐỒNG dưới đây. `packages/shared` do bên backend sửa; web chỉ import, nếu schema chưa có thì tạm khai trong web và ghi chú, không sửa `packages/shared`.

## Hợp đồng với backend
- `PageType` chỉ còn `blog | product` (sau này thêm 2–3 kiểu). Bài có thêm `researchMode: boolean` ở `ArticleCreate`, `ArticleDetail`.
- Trợ lý: `POST /writing/assistant/ask` body `{ question, page, history }`, trả SSE với sự kiện `delta {text}`, `done {sources:[{title,url}], usedWeb}`, `error {message}`. Gọi bằng cách giống các lượt SSE khác của `/writing` (xem `be-client.ts`, `draft-stream.ts`).

## 1. Quy ước màu trạng thái (toàn app)
Xong = XANH LÁ, chưa xong (đang chờ, đang làm) = VÀNG, lỗi = ĐỎ, còn lại = xám.
- `globals.css`: thêm `.status` (huy hiệu có chấm tròn màu đầu dòng, chữ ≥ 13px) với `.status-done` (nền xanh lá nhạt, chữ xanh lá đậm), `.status-wait` (vàng), `.status-error` (đỏ), `.status-idle` (xám). Đạt tương phản AA. Chấm của trạng thái đang chạy nhấp nháy nhẹ.
- `_components/status.tsx` (mới): `<StatusBadge tone label />`, và `_utils/status.util.ts` (mới) ánh xạ mọi trạng thái trong app sang `{tone, label tiếng Việt}`, có test:
  - Bài: `new` → "Mới tạo" (vàng), `outline_review` → "Chờ duyệt dàn ý" (vàng), `draft` → "Đang soạn bài" (vàng), `approved` → "Đã duyệt" (xanh lá). Đọc `ArticleStatusSchema` để không sót giá trị; giá trị lạ hiện nguyên văn, xám.
  - Lượt nghiên cứu và job: chạy/đợi → vàng, xong → xanh lá, lỗi/thất bại → đỏ (đọc enum thật trong code).
  - Mức rule: H → đỏ "Cần sửa", W → vàng "Gợi ý", đạt → xanh lá.
  - Đồng bộ website: đang chạy → vàng, xong → xanh lá, lỗi → đỏ.
- Dùng `StatusBadge` ở mọi nơi đang hiện trạng thái chữ thô: danh sách bài (cột Trạng thái hiện "draft", "outline_review"… phải đổi sang tiếng Việt), Tổng quan, danh sách lượt nghiên cứu, bảng cụm/từ khóa nếu có trạng thái, tiến độ job, panel rule/SEO của bài, trang Website. Không đụng trang `/competitors` ngoài việc nhận class chung nếu tự nhiên.

## 2. Phông chữ
Đổi sang cặp chữ dễ nhìn có đủ dấu tiếng Việt: tiêu đề `Lexend` (đậm 600), nội dung `Plus Jakarta Sans` (400/500/600), qua `next/font/google` với `subsets: ["latin","vietnamese"]`, biến `--font-display` và `--font-sans`. `globals.css`: `h1,h2,h3` dùng `--font-display`; body dùng `--font-sans` (cỡ 15px, dòng 1.6). Giữ fallback `"Segoe UI", system-ui`.

## 3. Màn Viết bài mới (`/writing/new`): dựng lại, bớt bước nhồi một trang
Ý tưởng: một việc mỗi lần nhìn, phần còn lại ẩn đến khi cần.
- Trang chính chỉ có: tiêu đề "Viết bài mới"; ô nhập từ khóa chính cỡ lớn (cao 56px, chữ 18px, có icon tìm); hàng "Kiểu bài" dạng các thẻ chọn một (Bài blog, Trang sản phẩm; để mảng dữ liệu `ARTICLE_TYPES` dễ thêm kiểu mới); một công tắc/ô tick riêng "Sản phẩm chưa có dữ liệu (AI tự tìm tài liệu)" kèm một dòng giải thích ("AI tìm tài liệu trên web rồi viết, không dùng dữ liệu công ty"). Công tắc này KHÔNG phải một kiểu bài; nó gửi `researchMode`. Nút chính "Tạo bài" cuối, có spinner khi chạy.
- "Tùy chỉnh thêm" là một vùng gập, mặc định đóng, bên trong chia thành các thẻ nhỏ có thể mở riêng (accordion): (a) Ý định tìm kiếm (chọn 1–3, bố cục), (b) Gợi ý cho AI (từ khóa phụ, câu hỏi thường gặp, ghi chú), (c) Thông tin của Hupuna cho bài này, (d) Độ dài và phong cách (`StyleFields`), (e) Nhóm sản phẩm. Mỗi thẻ có tóm tắt một dòng khi đóng (ví dụ "Ý định: So sánh"). Bài `researchMode` bật thì ẩn thẻ (c) và (e) vì không dùng dữ liệu công ty.
- Giữ nguyên logic gửi, validate, prefill từ URL (`parseWritingQuery`) và `ArticleCreateSchema`. Bỏ giá trị `research` khỏi ô kiểu bài.
- Dưới 768px vẫn dùng được; mọi ô nhập ≥ 40px.
- Trang bài chi tiết `/writing/[id]`: nơi đang cho đổi kiểu bài thì tách ô tick `researchMode` giống trên; thẻ Brief hiện nguồn đã tìm khi `researchMode` bật (đang làm theo `pageType`, đổi sang `researchMode`).

## 4. Trang Website (`/data`): hiển thị thông tin web hiện tại bằng API đã có
Dùng `GET /catalog/groups`, `GET /catalog/products`, `GET /catalog/posts?q=`, `POST /catalog/sync` (job), `GET/PUT /settings/company`.
- Hàng chỉ số: số nhóm sản phẩm, số sản phẩm, số bài và trang, lần đồng bộ gần nhất (lấy `syncedAt` lớn nhất của sản phẩm, hiện dạng "x phút trước"); nút "Đồng bộ website" có spinner, thanh tiến độ và `StatusBadge`.
- Thẻ "Nhóm sản phẩm": cây nhóm có số sản phẩm; bấm một nhóm lọc bảng sản phẩm.
- Thẻ "Sản phẩm": bảng (tên có link mở website, nhóm, số thuộc tính), ô tìm kiếm, phân trang hoặc cuộn có giới hạn, bấm dòng mở ngăn kéo xem mô tả và thuộc tính.
- Thẻ "Bài và trang trên website": danh sách tiêu đề + link, ô tìm kiếm (dùng `/catalog/posts?q=`); kiểm tra hành vi khi `q` rỗng và dùng cách hợp lý.
- Thẻ "Thông tin công ty" (đang có) giữ nguyên chức năng, bố cục gọn.
- Đủ 4 trạng thái cho mỗi thẻ: đang tải (skeleton), rỗng (hướng dẫn bấm đồng bộ), lỗi (có "Thử lại"), có dữ liệu.

## 5. Nút Trợ lý nổi, kéo được, có ở mọi màn
- `_components/assistant/` (mới), gắn trong `layout.tsx` (không hiện ở `/login`).
- Nút tròn 56px, gradient neon xanh có phát sáng, icon tia sáng/bong bóng, nhãn tooltip "Trợ lý". Kéo thả bằng pointer events (chuột và cảm ứng), tự hít vào cạnh trái hoặc phải gần nhất khi thả, nhớ vị trí trong `localStorage`, không bao giờ ra ngoài màn hình (kẹp theo kích thước cửa sổ, cập nhật khi đổi cỡ). Phân biệt kéo và bấm (di chuyển < 5px là bấm). Bàn phím: Tab tới được, Enter hoặc Space mở, phím mũi tên dịch chuyển khi đang focus nút, `Ctrl+/` mở trợ lý từ mọi nơi.
- Bấm mở khung hội thoại nổi cạnh nút (rộng 380px, cao tối đa 70vh, trên màn hình hẹp thì gần toàn chiều rộng): tiêu đề "Trợ lý tra cứu", nút đóng, danh sách tin nhắn cuộn, ô nhập ở cuối (Enter gửi, Shift+Enter xuống dòng, tối đa 500 ký tự, đếm ký tự khi gần hết), 3 gợi ý nhanh khi chưa có tin nhắn (ví dụ "Màng PE khác màng bóng khí chỗ nào?", "Title chuẩn SEO dài bao nhiêu ký tự?", "Rank Math cần điền gì?").
- Trả lời hiện dần theo luồng `delta`, có spinner và chữ "Đang tra cứu…" từ lúc gửi tới khi có chữ đầu tiên; nút "Dừng" hủy luồng (AbortController); khi xong hiện "Nguồn" là các link mở tab mới và một nhãn nhỏ "Có tra web" khi `usedWeb`. Lỗi hiện khối đỏ có "Thử lại". Hiển thị `**đậm**` và danh sách gạch đầu dòng bằng bộ render nhỏ tự viết, KHÔNG dùng `dangerouslySetInnerHTML`, không thêm dependency.
- Gửi kèm `page` (đường dẫn hiện tại) và tối đa 6 tin nhắn gần nhất làm `history`. Lịch sử giữ trong bộ nhớ của phiên (không lưu lâu dài), có nút "Cuộc mới".
- Chuyển động mượt (mở khung co giãn từ nút, tin nhắn vào nhẹ), tôn trọng `prefers-reduced-motion`. WCAG AA: khung là `role="dialog"` có `aria-label`, đóng bằng Esc, trả focus về nút.

## 6. Chung
- Mọi thao tác chờ có spinner (đã có `Spinner`). Chữ ≥ 13px.
- Màu: giữ theme neon xanh hiện tại cho phần còn lại; chỉ các huy hiệu trạng thái dùng bộ xanh lá/vàng/đỏ trên.

## Kiểm tra
- `npm run typecheck`, `npm run lint`, `npm test` trong `apps/web` qua; thêm test cho `status.util.ts`, hàm kẹp vị trí và hít cạnh của nút trợ lý, bộ render markdown nhỏ, đọc luồng SSE của trợ lý (dùng dữ liệu giả).
- Không chạy `npm run build` (dev server của người dùng đang dùng `.next`); thay bằng `npx tsc --noEmit`.
- Báo lại từng màn: đã sửa gì, chỗ nào chưa sửa kèm lý do.

## Cách làm
Surgical ngoài phạm vi trên, không thêm dependency, không commit, chữ giao diện tiếng Việt ngắn tự nhiên. Không đụng `apps/writer`, `apps/api`, `packages/shared`.
