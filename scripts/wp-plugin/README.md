# Hupuna SEO Tool Bridge v1.1.0 (WordPress Plugin)

Plugin siêu nhẹ kèm trang **Cài đặt** trong WordPress Admin (`Cài đặt → Hupuna SEO Bridge`) giúp Tool SEO đẩy bài viết dạng **Bản nháp (`draft`)** trực tiếp từ trình duyệt lên WordPress (kèm ảnh, ảnh đại diện, Rank Math SEO và FAQ Schema).

## Cách cài đặt / cập nhật trên WordPress

1. Vào **Plugin → Thêm mới → Tải plugin lên** (`https://xopnobochang.com/wp-admin/plugin-install.php?tab=upload`).
2. Chọn file `hupuna-seo-bridge.zip` trong thư mục này → bấm **Cài đặt ngay**.
   - Nếu đang có bản `1.0.0`, bấm **Thay thế hiện tại bằng bản đã tải lên**.
3. Bấm **Kích hoạt plugin** → bấm nút **Cài đặt** ngay dưới tên `Hupuna SEO Tool Bridge` (hoặc vào **Cài đặt → Hupuna SEO Bridge**).

## Các mục cấu hình có sẵn

1. **Bật / Tắt kết nối Tool SEO**: công tắc tổng để tạm khóa khi bảo trì.
2. **Danh sách Origin được phép (CORS)**: thêm/sửa domain của Tool SEO trực tiếp trên giao diện (mặc định sẵn `https://tool-seo-web.vercel.app`, `http://localhost:3000`).
3. **Chế độ an toàn (Luôn ép lưu Bản nháp)**: chặn mọi thao tác đăng công khai trực tiếp từ Tool.
4. **Chuyên mục mặc định**: Tool SEO tự chọn sẵn chuyên mục này khi đẩy bài.
5. **Rank Math SEO & Schema FAQ**: bật/tắt ghi 3 trường Rank Math (`Title`, `Description`, `Focus Keyword`) và giữ khối `application/ld+json` hợp lệ cho cả tài khoản Biên tập viên.
6. **Khối kết nối nhanh & Lịch sử 10 bài gần nhất**: kiểm tra trạng thái HTTPS/Rank Math, nút copy URL, nút mở nhanh trang tạo Mật khẩu ứng dụng và bảng theo dõi 10 bài vừa đẩy từ Tool.
