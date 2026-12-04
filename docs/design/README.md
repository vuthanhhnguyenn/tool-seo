# Giao diện chuẩn của dự án

Lấy theo frame chính của file Figma [Sales Management Dashboard (Community)](https://www.figma.com/design/RbRh4CapImH4NbEw9JETEg/Sales-Management-Dashboard--Community-?node-id=1-307), tác giả ghi trên frame: nickelfox.com. Mã màu dưới đây ước lượng từ ảnh chụp frame ngày 2026-12-04, chưa đọc trực tiếp từ Figma.

Chỉ mượn phong cách (màu, khung, thẻ, nút). Không dựng các số liệu hay biểu đồ trong frame nếu tool không có dữ liệu thật.

## Màu

| Tên | Mã | Dùng cho |
|---|---|---|
| `page` | `#171821` | Nền trang, nền ô nhập |
| `surface` | `#21222d` | Nền thẻ |
| `raised` | `#2b2b36` | Nền nút thường |
| `line` | `#34353f` | Đường viền |
| `muted` | `#a0a1a7` | Chữ phụ |
| `accent` | `#a9dfd8` | Mục đang chọn, nút chính |
| `orange`, `blue`, `pink` | `#fcb859`, `#28aeeb`, `#f2c8ed` | Phân biệt nhóm dữ liệu |
| `danger` | `#ff8a8a` | Lỗi |

Khai báo trong `apps/web/src/app/globals.css`. Dùng bằng class Tailwind (`bg-surface`, `text-muted`...), không viết mã màu trong component.

## Thành phần dùng chung

| Cần | Dùng |
|---|---|
| Khung trang có tiêu đề | `Shell` trong `app/_components/ui.tsx` |
| Thẻ | `Card`, hoặc class `card` |
| Nút thường, nút chính | `button`, `primary` |
| Ô nhập, ô chọn | `field` |
| Báo lỗi | `Problem` |
| Thanh bên | `app/_components/sidebar.tsx`, đã có mục cho cả hai module |

Font: Inter nếu máy có, nếu không thì font hệ thống. Giao diện chỉ có chế độ tối.
