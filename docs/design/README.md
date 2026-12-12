# Giao diện chuẩn của dự án

Theme **sáng**, lấy theo website công ty [hupuna.com](https://hupuna.com). Bảng màu và font đã đối chiếu với file `hupuna-base-style.css` của website ngày 2026-12-07.

Chỉ mượn phong cách (màu, khung, thẻ, nút). Không dựng các số liệu hay biểu đồ khi tool không có dữ liệu thật.

## Màu

Khai báo trong `apps/web/src/app/globals.css` (`:root` và `@theme inline`).

| Tên | Mã | Dùng cho |
|---|---|---|
| `page` | `#eef3ff` | Nền trang |
| `surface` | `#ffffff` | Nền thẻ, nền thanh công cụ |
| `raised` | `#f4f7ff` | Nền phụ: hàng hover, đầu nhóm, nút thường |
| `line` | `#dbe4fa` | Đường viền, đường kẻ bảng |
| `text` | `#0f1b3d` | Chữ chính |
| `muted` | `#53648c` | Chữ phụ, nhãn cột |
| `accent` | `#1f6bff` | Mục đang chọn, nút chính, viền khi focus |
| `on-accent` | `#ffffff` | Chữ trên nền `accent` |
| `navy` | `#0b1f4d` | Nền đậm, trạng thái hover của nút chính |
| `yellow` | `#ffc83d` | Viền khối gợi ý (`.hint`) |
| `orange` | `#b45309` | Nhãn cảnh báo |
| `blue` | `#1f6bff` | Nhãn thông tin |
| `pink` | `#ff8ad8` | Phân biệt nhóm dữ liệu |
| `danger` | `#e11d48` | Lỗi, thao tác phá huỷ |
| `hint-bg` | `#fff8e1` | Nền khối gợi ý (`.hint`) |

`--danger` đậm hơn đỏ brand `#ED2C4F` của hupuna.com để chữ trắng trên nền đỏ đạt WCAG AA.

Dùng bằng class Tailwind (`bg-surface`, `text-muted`, `border-line`...) hoặc class component trong `globals.css`. **Không viết mã màu trong component.**

## Font

**Lexend** cho tiêu đề và **Plus Jakarta Sans** cho nội dung (Google Fonts, nạp trong `apps/web/src/app/layout.tsx`).

## Thành phần dùng chung

| Cần | Dùng |
|---|---|
| Khung trang có tiêu đề | `Shell` trong `app/_components/ui.tsx` |
| Thẻ | `Card`, hoặc class `card` |
| Nút thường, nút chính | class `btn`, `btn-primary` |
| Ô nhập, ô chọn | class `field` |
| Báo lỗi | `Problem` |
| Thanh bên | `app/_components/sidebar.tsx`, đã có mục cho cả hai module |

## Lớp hiệu ứng tương tác

Định nghĩa trong `@layer components` cuối `globals.css`, giữ trong layer để Tailwind override được khi cần.

| Class / quy tắc | Công dụng |
|---|---|
| `.table-scroll` | Bọc bảng dài: cuộn dọc tối đa `70vh`, ghim `thead` khi cuộn |
| `.skeleton` | Khung xương khi tải: nền sóng chuyển động nhẹ, bo góc 6px |
| `.spinner` | Vòng xoay nhỏ đặt cạnh chữ trong nút đang xử lý |
| `.check-hit` | Vùng bấm cho checkbox/radio: 18px + 8px đệm, tổng 26px |
| Nút `.btn`, tab, mục menu | Cao tối thiểu 32px; hover đổi nền; nhấn lún 1px |
| Checkbox, radio | Cạnh 18px, con trỏ bàn tay, vùng bấm tối thiểu 24px |
| `.field` | Focus có viền `accent` và quầng sáng; `aria-invalid="true"` viền `danger` |
| `.hint` | Nền `hint-bg`, viền trái `yellow` |
| Bảng | Hàng hover nền `raised` |

Chuyển động (panel trượt vào, menu bung, tabpanel/alert mờ dần) đều tôn trọng `prefers-reduced-motion`: khi người dùng bật giảm chuyển động, mọi animation và transition gần như tắt hẳn.
