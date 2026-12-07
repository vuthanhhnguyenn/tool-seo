# Giao diện chuẩn của dự án

Theme **sáng**, lấy theo website công ty [hupuna.com](https://hupuna.com). Bảng màu và font đã đối chiếu với file `hupuna-base-style.css` của website ngày 2026-12-07.

Chỉ mượn phong cách (màu, khung, thẻ, nút). Không dựng các số liệu hay biểu đồ khi tool không có dữ liệu thật.

## Màu

Khai báo trong `apps/web/src/app/globals.css` (`:root` và `@theme inline`).

| Tên | Mã | Dùng cho |
|---|---|---|
| `page` | `#f3f4f7` | Nền trang |
| `surface` | `#ffffff` | Nền thẻ, nền thanh công cụ |
| `raised` | `#f7f8fa` | Nền phụ: hàng hover, đầu nhóm, nút thường |
| `line` | `#e5e7eb` | Đường viền, đường kẻ bảng |
| `text` | `#333333` | Chữ chính |
| `muted` | `#6b7280` | Chữ phụ, nhãn cột |
| `accent` | `#06539f` | Mục đang chọn, nút chính, viền khi focus |
| `on-accent` | `#ffffff` | Chữ trên nền `accent` |
| `navy` | `#17335f` | Nền đậm, trạng thái hover của nút chính |
| `yellow` | `#ffc107` | Viền khối gợi ý (`.hint`) |
| `orange` | `#a16207` | Nhãn cảnh báo |
| `blue` | `#1d6fd1` | Nhãn thông tin |
| `pink` | `#f2c8ed` | Phân biệt nhóm dữ liệu |
| `danger` | `#d61f42` | Lỗi, thao tác phá huỷ |
| `hint-bg` | `#fff8e1` | Nền khối gợi ý (`.hint`) |

`--danger` đậm hơn đỏ brand `#ED2C4F` của hupuna.com để chữ trắng trên nền đỏ đạt WCAG AA.

Dùng bằng class Tailwind (`bg-surface`, `text-muted`, `border-line`...) hoặc class component trong `globals.css`. **Không viết mã màu trong component.**

## Font

**Be Vietnam Pro** (Google Fonts, nạp trong `apps/web/src/app/layout.tsx`), thay cho Poppins-SVN mà hupuna.com dùng. Be Vietnam Pro là font gần nhất có đủ dấu tiếng Việt.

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
