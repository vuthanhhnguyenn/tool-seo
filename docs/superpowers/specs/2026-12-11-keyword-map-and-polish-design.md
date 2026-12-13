# Keyword map (bước 5) và đánh bóng nghiên cứu từ khóa

Ngày 11/12/2026. Học từ every-app/open-seo (chỉ phần giao diện và nghiên cứu từ khóa; OpenSEO không có phần viết bài).

## Vì sao

Bước 5 của CLAUDE.md (mỗi cụm gắn đúng một trang) chưa có code. Sau bước gom cụm, người dùng phải tự nhớ cụm nào đã có bài, cụm nào cần viết mới. OpenSEO cho thấy hai thứ đáng lấy: bản đồ cụm → trang kèm lý do, và bộ nguyên tắc giao diện (số tóm tắt trước bảng, một nút chính mỗi màn, việc tốn tiền nói giá trước).

## Mục tiêu

1. Mỗi cụm có một "trang đích": bài/sản phẩm đã có trên WordPress, hoặc trang mới đề xuất, hoặc "để sau". Luôn kèm lý do AI. Người dùng sửa được, có nút quay về bản AI.
2. Cảnh báo khi hai cụm cùng gắn một bài (cannibalization) và khi người dùng chạy lại nghiên cứu cho cùng từ gốc trong 30 ngày.
3. Màn nghiên cứu theo nguyên tắc giao diện của OpenSEO: tiêu đề trang giữ nguyên ở mọi trạng thái (tải, lỗi, rỗng), bộ lọc nằm trên URL, việc tốn tiền nói giá trước khi chạy.

## Không làm

Theo dõi thứ hạng, backlink, Search Console, DataForSEO volume, topical map, tự xử lý cannibalization (301, canonical). Không gộp biến thể "cùng lượt tìm" của OpenSEO: repo này không lưu chuỗi 12 tháng, nên không có dấu hiệu để gộp. Không đăng gì vào WordPress.

## Cách làm đã chọn (B: code lọc trước, AI quyết)

Đã cân nhắc A (AI ghép thẳng, dễ bịa URL) và B. Chọn B vì hợp quy tắc "AI chỉ chọn trong danh sách code đưa", đã dùng cho gợi ý link.

### Backend (`apps/api/src/modules/keyword-research`)

- Ứng viên: dùng lại `matchLinkTargets` (core/catalog) với từ chính và từ phụ của cụm, tối đa 5 bài hoặc sản phẩm mỗi cụm. Cụm không có ứng viên thì AI chỉ được chọn "trang mới" hoặc "để sau".
- Một lượt AI cho cả lượt nghiên cứu (nhiều cụm một lần, tối đa 20 cụm; hơn thì chia lô). Prompt `prompts/keyword-research/km-map.md`; gọi qua `AiCallService` và `runWithFixes`. Kết quả validate bằng zod. Mỗi cụm trả: `kind` (`existing` | `new` | `later`), `url` (chỉ khi `existing`, phải nằm trong ứng viên), `title` (khi `new`), `reason` (bắt buộc).
- Luật `KM-01..04` (mức B, chặn): URL phải thuộc danh sách ứng viên; `new` phải có `title`; mọi cụm có lý do; không cụm nào thiếu quyết định. Cảnh báo (W): hai cụm cùng một URL.
- Lưu theo mẫu `Editable<T>` (`effective()`), kèm `editedBy`/`editedAt`; thêm endpoint `POST research/runs/:id/map` (chạy), `PATCH research/clusters/:id/map` (sửa hoặc quay về bản AI). `RunDetail` trả thêm `map` cho từng cụm. Schema shared mới trong `packages/shared`.
- Chạy lại khi đã có chỉnh sửa: hỏi xác nhận, nói rõ bao nhiêu mục mất (quy ước CLAUDE.md).

### Cache và cảnh báo (backend + web)

- Khi tạo lượt mới với cùng từ gốc và cùng nhóm sản phẩm đã có lượt xong trong 30 ngày: trả `similarRunId`; giao diện hỏi "Mở lượt cũ hay chạy lại?". Không tự bỏ qua lượt chạy.

### Giao diện (`apps/web/src/app/research`)

- Đầu cụm hiện "Trang đích": loại (bài đã có / trang mới / để sau), tiêu đề + URL, lý do, nút `Sửa`. Một nút chính vẫn là "Viết bài cho cụm này"; nếu trang đích là bài đã có thì nút đổi thành "Viết lại bài này" chỉ khi người dùng bật; mặc định giữ như cũ.
- Ô số liệu thêm "Chưa ghép trang" khi có cụm chưa ghép; nút "Ghép trang bằng AI" ở thanh thao tác của lượt, ghi số cụm và nói rõ số lần gọi AI.
- Cụm "để sau" vẫn xem được, có nhãn, không biến mất.
- Trạng thái đủ bốn loại (đang tải, rỗng, lỗi có thử lại, có dữ liệu) cho vùng trang đích, giữ tiêu đề trang ở mọi trạng thái. Bộ lọc, cụm đang chọn lưu trên URL (đã có `view`; thêm chip lọc).
- Chữ ngắn, tiếng Việt, theo quy tắc chữ trong `2026-12-11-research-writing-ui-design.md`.

## Ràng buộc

TDD cho logic thuần (ứng viên, luật, chia lô, gộp xung đột). Không thêm dependency. Không đổi contract `ClusterHandoff`. Secret chỉ trong `.env`. Tên người dùng trong commit, không thẻ Claude. Dữ liệu thật trong MongoDB Atlas dùng chung: không xóa.

## Việc để người làm quyết định

Tên trường và vị trí lưu trong collection hiện có (`db/collections.ts`); chia lô bao nhiêu cụm cho vừa ngữ cảnh model; câu chữ prompt.

## Cách thực hiện

Chia thành các đợt theo skill `opencode-plan-split`, mỗi task chạy bằng `codex exec` (gpt-5.6 sol, medium) trong worktree riêng, tôi review từng task trước khi gộp. Shared schema làm trước (đợt 0), backend và giao diện chạy song song sau đó.
