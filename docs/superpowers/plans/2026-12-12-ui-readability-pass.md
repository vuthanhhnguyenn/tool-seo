# Rà soát UI: chữ bé, ô nhập khó dùng, thao tác khó

Ngày: 2026-12-12. Phạm vi: `apps/web` (trừ `/competitors`, chưa động tới). Chỉ giao diện, không đổi logic hay API.

## Vấn đề (từ ảnh người dùng gửi: thẻ "Trang đích" khi bấm Sửa)

- Nhãn ("Loại trang", "Tiêu đề", "Lý do") nằm cạnh ô nhập, ô nhập co theo nội dung nên bị cắt ("Hộp giấy trụ tròn: các loạ…"), ô lý do chỉ 2 dòng, chữ nhỏ, các ô lệch hàng.
- Nguyên nhân gốc: `.field` trong `globals.css` không có chiều rộng và chiều cao tối thiểu; `<label>` là inline. Lỗi lặp ở mọi form dùng `field`.
- Chữ bé khắp nơi: `text-xs` (12px) dùng 298 lần, `text-[11px]` 61 lần, `text-[10px]` 8 lần. Nút cao khoảng 32px (nhỏ hơn 40px).

## Mục tiêu

Mọi thứ đọc được ở cỡ chữ ≥ 13px (nội dung chính 15px), mọi nút và ô nhập cao ≥ 40px, nhãn nằm trên ô và ô nhập rộng hết khung, chỗ nhập nhiều chữ có ô đủ lớn. Đạt WCAG AA. Dùng được từ 768px.

Anti-goal: đổi màu thương hiệu, bố cục tổng của trang, hay bỏ thông tin đang hiển thị.

## Làm

### 1. Sửa gốc trong `globals.css` (trước, vì ăn cho cả app)
- `@theme`: đặt `--text-xs: 0.8125rem` (13px) và `--text-sm: 0.9375rem` (15px) để mọi `text-xs`, `text-sm` đang dùng đều lớn lên. Thay `text-[10px]` và `text-[11px]` trong code bằng `text-xs`.
- `.field`: `width: 100%`, `min-height: 2.5rem`, `font-size: 0.9375rem`, `padding: 0.5rem 0.75rem`; `textarea.field` có `min-height: 6rem`, `resize: vertical`, `line-height: 1.5`; `select.field` cao 2.5rem. Nếu có chỗ dùng `.field` cần ô hẹp trong hàng (lọc, thanh công cụ), thêm class `field-auto` (width auto) và gắn đúng chỗ đó; kiểm tra từng chỗ dùng `field` trước khi đổi.
- `.btn`: `min-height: 2.5rem`, `padding: 0.5rem 1rem`, `font-size: 0.9375rem`. Thêm `.btn-sm` (cao 2rem, chữ 13px) chỉ cho nút trong hàng bảng dày.
- `label` chứa `.field`: nhãn trên, ô dưới, khoảng cách 0.375rem (`label:has(> .field)` hoặc class `.form-label`), nhãn đậm 500 màu `--text`.
- `.badge`, `.chip`: chữ ≥ 13px, padding rộng hơn một chút.
- Tương phản: màu `--muted` phải đạt 4.5:1 trên nền trắng và `--page`; nếu không đạt thì làm đậm.

### 2. Dựng lại thẻ "Trang đích" (`research/[id]/_components/target-card.tsx`)
- Khi bấm Sửa: biểu mẫu xếp dọc, mỗi trường một hàng đầy chiều rộng: Loại trang, Tiêu đề (hoặc URL), Lý do (textarea ≥ 4 dòng). Hai nút "Lưu" (chính) và "Hủy" ở cuối, "Lưu" có spinner khi đang lưu. Nhãn rõ ràng, có chữ trợ giúp ngắn nếu cần.
- Chế độ xem: tiêu đề trang đích cỡ 17px đậm, lý do 15px, nút "Sửa" gọn ở góc phải.

### 3. Rà từng màn và sửa chỗ còn khó dùng
Mở bằng `npm run dev` hoặc đọc code của từng màn dưới đây, ghi lại chỗ vi phạm và sửa:
`/` (tổng quan), `/writing`, `/writing/new`, `/writing/[id]` (toàn bộ `_components`: dàn ý, bài, SEO, link, rule, phiên bản, xuất), `/research`, `/research/[id]` (bảng từ khóa, cụm, thanh chọn hàng loạt, hộp thoại chọn, thẻ chỉ số, ô bên cạnh), `/data`, `/rules`.
Danh sách kiểm cho mỗi màn:
- Vùng bấm ≥ 40px, hộp kiểm và nút tròn có vùng bấm ≥ 32px; khoảng cách giữa hai nút bấm ≥ 8px.
- Biểu mẫu xếp dọc, nhãn trên ô; dòng có 2 ô ngang chỉ khi ≥ 768px.
- Nhiều chữ thì dùng textarea đủ lớn; ô số thì ô đủ rộng hiện hết số.
- Bảng: hàng cao ≥ 44px, tiêu đề cột rõ, số căn phải, không cắt chữ khó hiểu (dùng xuống dòng hoặc `title`).
- Hộp thoại và ngăn kéo: rộng đủ (≥ 480px), có tiêu đề rõ, nút chính nổi bật, đóng bằng Esc.
- Mọi thao tác chờ đều có spinner (dùng `Spinner` trong `_components/ui.tsx`; nếu chưa có thì tạo); trạng thái lỗi có nút thử lại; trạng thái trống có hướng dẫn việc kế tiếp.
- Không có chữ nhỏ hơn 13px, không dùng màu một mình để báo trạng thái (kèm chữ hoặc icon).

### 4. Ghi lại
Cuối báo cáo liệt kê từng màn: đã sửa gì, và chỗ nào chưa sửa kèm lý do.

## Kiểm tra
- `npm run typecheck`, `lint`, `test`, `build` trong `apps/web` đều qua.
- Không còn `text-[10px]`/`text-[11px]` (grep).
- Mở lại thẻ "Trang đích", bấm Sửa: nhãn nằm trên ô, ô rộng hết khung, lý do hiện ≥ 4 dòng.

## Cách làm
Surgical, không thêm dependency, không commit, không đụng `/competitors` ngoài việc nhận token chung. Chữ giao diện tiếng Việt ngắn, tự nhiên.
