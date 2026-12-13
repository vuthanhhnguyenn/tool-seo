# Làm lại UI/UX theo kiểu AIKTP (theme Hupuna)

Ngày: 2026-12-12. Phạm vi: `apps/web` (Next.js + Tailwind v4). Không đổi `apps/api`, `apps/writer`, `packages/shared`.

## Mục tiêu

Người marketing dùng tool dễ như AIKTP: menu có nhóm, mỗi trang một việc, form ít ô, bảng rõ, chữ dễ đọc. Giữ nguyên mọi tính năng hiện có. Màu theo theme dự án (`--accent #06539f`, `--navy #17335f`, `--yellow #ffc107`), không dùng màu của AIKTP.

Anti-goal: bớt hay ẩn tính năng nào đang chạy; thêm tính năng mới; đụng trang `/competitors` ngoài việc nó xuất hiện trong menu và đổi theo token chung.

## Tham chiếu AIKTP (đã xem)

- Khung: sidebar trái có tiêu đề nhóm viết hoa nhỏ (CONTENT, SEO OPPORTUNITIES…), mục đang chọn là nút bo tròn nền xanh chữ trắng, mục khác chữ xám + icon đường nét. Đầu trang nội dung: tiêu đề đậm + một dòng mô tả xám, nút hành động chính bên phải (nền tối).
- Write article: một thẻ bo góc, đánh số "1. Chọn website", "2. Nhập chi tiết". Chỉ hai ô chính: Từ khóa chính, Độ dài bài. "Tùy chọn nâng cao (tiêu đề, dàn ý, ảnh)" thu gọn mặc định. Một nút lớn full-width ở cuối. Cột phải là thẻ "Tự động hóa" nhỏ.
- Articles: bảng Bài viết | Từ khóa | Website | Độ dài | Trạng thái | Thao tác, có lọc trạng thái và nút "Tạo bài mới".
- Keyword research: thanh tìm kiếm to ở trên (ô từ khóa + nút Tìm), trạng thái trống có một dòng hướng dẫn giữa trang, kết quả hiện bên dưới.
- SEO overview: hàng chỉ số, khối "Bước tiếp theo" có điểm và nút, danh sách bài gần đây.

## Hướng thiết kế (frontend-design)

Hướng: gọn, sáng, đáng tin (kiểu công cụ làm việc, không trang trí). Giữ font Be Vietnam Pro (đã có dấu tiếng Việt đầy đủ), tăng cỡ chữ thân lên 15px, tiêu đề trang 22px/600, nhãn nhóm menu 11px viết hoa giãn chữ. Nền trang `--page`, thẻ trắng bo 12px viền `--line`, đổ bóng rất nhẹ. Mục menu đang chọn: nền `--accent`, chữ trắng (thay nền vàng hiện tại). Icon lucide-style đường nét 1.75px (SVG nội tuyến như sidebar hiện tại, không thêm dependency). Trạng thái focus rõ, tương phản đạt WCAG AA, dùng được từ 768px.

## Công việc

1. **Token và thành phần dùng chung** (`globals.css`, `_components/ui.tsx`): chỉnh `.card`, `.btn`, `.btn-primary`, `.field`, `.table`, `.badge`; thêm `PageHeader` (tiêu đề, mô tả, vùng hành động), `Section` có số thứ tự, `EmptyState`. Chỉ đổi giá trị và thêm; không đổi tên class đang dùng.
2. **Khung menu** (`_components/sidebar.tsx`, `layout.tsx`): sidebar 240px có nhóm:
   - TỔNG QUAN: Tổng quan (`/`)
   - TỪ KHÓA: Nghiên cứu từ khóa (`/research`)
   - NỘI DUNG: Viết bài (`/writing/new`), Bài viết (`/writing`)
   - ĐỐI THỦ (nhóm riêng): Nghiên cứu đối thủ (`/competitors`)
   - HỆ THỐNG: Website (`/data`, đổi nhãn từ "Dữ liệu"), Quản lý Rule (`/rules`)
   Dưới 768px: thu thành thanh icon như hiện tại. Giữ `aria-current`, `aria-label`.
3. **Viết bài**:
   - `/writing` thành trang danh sách bài (dùng lại `article-list.tsx`): tiêu đề "Bài viết", nút "+ Viết bài mới", lọc trạng thái, bảng như AIKTP.
   - `/writing/new` (mới) chứa form `new-article.tsx` bố cục AIKTP: Từ khóa chính, Nhóm sản phẩm, Độ dài/phong cách ở khối chính; mọi ô còn lại (từ khóa phụ, câu hỏi, ý định, bố cục, ghi chú, dữ kiện, kiểu trang) vào khối "Tùy chọn nâng cao" thu gọn. Nút chính ở cuối thẻ. Giữ đúng logic gửi, validate và prefill từ URL.
   - Mọi link đang trỏ `/writing?...` để tạo bài (đặc biệt từ nghiên cứu từ khóa: `pick-plan.ts`, `target-card.tsx`) đổi sang `/writing/new?...`. Cập nhật test liên quan.
4. **Nghiên cứu từ khóa** (`research/page.tsx`, `_components/runs.tsx`): header + ô nhập từ khóa gốc nổi bật ở đầu trang như AIKTP, danh sách lượt chạy bên dưới dạng bảng. Trang chi tiết `/research/[id]`: chỉ áp token và header mới, giữ nguyên bố cục các panel.
5. **Tổng quan** (`page.tsx`): thay danh sách link bằng hàng chỉ số (số bài, bài đang nháp, bài đã duyệt, số lượt nghiên cứu), khối "Bước tiếp theo", danh sách bài gần đây. Chỉ dùng endpoint đã có (`/writing` danh sách, `/research` runs). Nếu thiếu dữ liệu cho một chỉ số thì bỏ chỉ số đó, không thêm endpoint.
6. **Trang Website** (`/data`): đổi tiêu đề thành "Website", dùng `PageHeader`; không đổi chức năng.

## Kiểm tra

- `npm run typecheck`, `npm run lint`, `npm test` trong `apps/web` đều 0 lỗi.
- `npm run build` qua.
- Mở app thật (`npm run dev`) xem các trang: `/`, `/writing`, `/writing/new`, `/writing/<id>`, `/research`, `/research/<id>`, `/data`, `/competitors`. Tạo thử một bài từ `/writing/new` và từ nút chọn ở nghiên cứu từ khóa, phải ra đúng form có prefill.

## Cách làm

Surgical: không refactor ngoài phạm vi trên; không thêm dependency; không commit; chữ giao diện tiếng Việt, viết tự nhiên, ngắn.

## Ngoài đợt này (cần tính năng mới, đã báo người dùng)

Kế hoạch nội dung (gom cụm đã chọn thành hàng đợi cần endpoint tổng hợp), Paraphrase, Woo SEO, mọi mục nhóm Tracking, GSC, Bing.
