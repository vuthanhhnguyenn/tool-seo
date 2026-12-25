# Chuẩn giao diện tool SEO

Giao diện đơn giản, yên tĩnh, giống app của Apple: nền xám nhạt, thẻ trắng, một màu xanh cho việc chính. Người dùng là team marketing, nên trang nào cũng phải nhìn là biết bấm vào đâu.

`apps/web/src/app/_utils/ui-standard.test.ts` tự bắt các lỗi hay gặp nhất: màu thô, mã màu viết thẳng, chuyển sắc, chữ quá nhỏ, trang bị bó hẹp. Test báo đỏ thì sửa theo tài liệu này, không nới test.

## 1. Bốn nguyên tắc

1. **Mỗi khung một việc chính.** Tối đa một nút xanh (`btn btn-primary`) trong một thẻ. Việc phụ dùng `btn`, việc ít dùng gom vào menu.
2. **Màu chỉ để báo trạng thái.** Xanh dương là chọn được hoặc đang chọn. Xanh lá, cam, đỏ là xong, cần xem, lỗi. Nhãn chỉ để phân loại (Blog, Danh mục, Long-tail) luôn trung tính.
3. **Rộng hết màn hình.** Trang không đặt `max-w-*`. Chỗ rộng ra thì dùng `grid` để xếp thêm cột, đừng kéo dài một ô nhập.
4. **Nói bằng chữ.** Nút ghi đúng việc sẽ xảy ra ("Lưu thay đổi"). Không dùng emoji, không thêm mũi tên vào chữ trên nút.

## 2. Khung trang

```tsx
import { Card, Shell, primary } from "../_components/ui";

export default function Page() {
  return (
    <Shell title="Tên giống trong thanh bên" description="Một câu nói trang này để làm gì." actions={<button className={primary}>Việc chính</button>}>
      <Card title="Tên khối">…</Card>
    </Shell>
  );
}
```

- `Shell` lo lề, tiêu đề và khoảng cách. Trang chi tiết cần khung riêng thì dùng cùng lớp `page-shell flex w-full min-w-0 flex-1`.
- Tiêu đề trùng tên trong `app/_components/sidebar.tsx`. Trang mới thêm vào cả thanh bên.
- Ngoại lệ được căn giữa và hẹp: đăng nhập, màn hình khóa, cài đặt lần đầu, cột hội thoại và cột chữ bài viết (dòng chữ dài quá 80 ký tự thì khó đọc).

## 3. Màu

Khai báo ở đầu `apps/web/src/app/globals.css`, có đủ nền sáng và nền tối.

| Tên | Sáng | Tối | Dùng cho |
|---|---|---|---|
| `page` | `#f5f5f7` | `#111113` | Nền trang |
| `surface` | `#ffffff` | `#1c1c1e` | Thẻ, ô nhập, thanh bên |
| `raised` | `#f5f5f7` | `#2a2a2d` | Khối con trong thẻ, nhãn, hàng đang trỏ |
| `line` | `#e3e3e8` | `#3a3a3e` | Viền, đường kẻ |
| `text` | `#1d1d1f` | `#f5f5f7` | Chữ chính |
| `muted` | `#62626a` | `#a3a3ab` | Chữ phụ, nhãn cột |
| `accent` | `#0066cc` | `#4da3ff` | Nút chính, link, mục đang chọn |
| `on-accent` | `#ffffff` | `#0b1a2b` | Chữ trên nền `accent` |
| `ok` | `#1b7a3d` | `#5fd08a` | Xong, đạt |
| `warn` | `#9a5b00` | `#f0b450` | Cần xem lại |
| `danger` | `#c9242f` | `#ff7b80` | Lỗi, xóa |

Viết `bg-surface`, `text-muted`, `border-line`. Nền nhạt của trạng thái: `bg-warn/8 text-warn`. Vì mọi màu đều có bản tối nên không cần viết `dark:`.

## 4. Thành phần có sẵn

Tìm ở đây trước khi viết mới.

| Cần | Dùng | Ở đâu |
|---|---|---|
| Khung trang, tiêu đề | `Shell`, `PageHeader` | `_components/ui.tsx` |
| Thẻ | `Card`, hoặc lớp `card` | `_components/ui.tsx` |
| Nút | `btn`, `btn btn-primary`, nút nhỏ thêm `btn-sm` | `globals.css` |
| Ô nhập, ô chọn | `field`; rộng theo nội dung thêm `field-auto` | `globals.css` |
| Chuyển mục, bộ lọc 2 đến 5 lựa chọn | `segmented`, nút con có `aria-pressed` hoặc `role="tab"` kèm `aria-selected`; nhiều mục thêm `segmented-scroll max-w-full` | `globals.css` |
| Chuyển mục có ô trượt theo mục đang chọn | `SlidingTabs` (`as="tabs"` khi đổi nội dung, `as="links"` khi cuộn tới phần trong trang), có phím mũi tên | `_components/sliding-tabs.tsx` |
| Trạng thái | `StatusBadge` với `statusInfo` | `_components/status.tsx`, `_utils/status.util.ts` |
| Nhãn phân loại | `rounded bg-raised px-1.5 py-0.5 text-xs` | |
| Bảng | lớp `table`, bọc `overflow-x-auto` hoặc `table-scroll` | `globals.css` |
| Hộp thoại | `Modal` | `_components/modal.tsx` |
| Phân trang | `Pagination` | `_components/ui.tsx` |
| Việc chạy lâu | `TaskLoading`: việc đang làm, phần trăm, đồng hồ, tự ghi các bước đã xong. Đổi `label` theo từng bước | `_components/task-progress.tsx` |
| Lượt nghiên cứu từ khóa đang chạy | `ResearchProgress` | `research/_components/research-progress.tsx` |
| Các bước Claude làm, lượt Claude chạy nền | `LiveSteps`, `DoneSteps`, `RunCard` | `my-assistant/_components` |
| Chữ AI đang viết ra | `useSmoothText`, bọc trong lớp `answer-live` | `lib/use-smooth-text.ts` |
| Đang tải lần đầu | lớp `skeleton` hoặc `Spinner` | |
| Trống | `EmptyState`, nói luôn bước tiếp theo | `_components/ui.tsx` |
| Lỗi | `Problem` kèm nút thử lại | `_components/ui.tsx` |
| Danh sách mở lại phải nhanh | `useList` | `lib/use-load.ts` |
| Chọn model AI | `ModelPicker` | `writing/_components/model-picker.tsx` |
| Khung hội thoại trong bài | `ChatPanel` | `writing/[id]/_components/chat-panel.tsx` |

## 5. Chữ và khoảng cách

- Font Lexend cho tiêu đề, Plus Jakarta Sans cho nội dung.
- Tiêu đề trang `text-2xl`, tiêu đề thẻ `font-semibold`, nội dung `text-sm`, chữ phụ `text-xs text-muted`. Không nhỏ hơn 12px, không đậm hơn `font-semibold`, không viết hoa cả cụm.
- Số trong bảng căn phải, thêm `tabular-nums`.
- Khoảng cách giữa các khối `gap-5`, trong thẻ `gap-3`. Khối lồng trong thẻ dùng nền `raised`, không lồng thẻ trong thẻ.

## 6. Chuyển động

- 0,15 đến 0,3 giây, dùng `var(--ease)`. Không để thứ gì chạy lặp lại, trừ dấu đang xử lý.
- Hiệu ứng vào trang dùng `animation … backwards`, không dùng `both`. `both` giữ `transform` trên `main`, làm mọi lớp phủ `fixed` bên trong bị lệch khỏi màn hình.
- Chỉ thẻ bấm được mới đổi khi trỏ vào.

## 7. Trước khi gửi

- [ ] Đủ bốn trạng thái: đang tải, trống, lỗi, có dữ liệu.
- [ ] Xem ở 1440 và 1920 (rộng hết), 390 (không cuộn ngang), nền sáng và nền tối.
- [ ] Dùng được bằng bàn phím: Tab tới được, Escape đóng hộp thoại, nút chỉ có biểu tượng thì có `aria-label`.
- [ ] Vùng bấm trên điện thoại từ 44px với nút chính.
- [ ] `npx vitest run src/app/_utils/ui-standard.test.ts`, `npx tsc --noEmit`, `npx eslint src` trong `apps/web` đều sạch.
