# Thiết kế ngắn: làm lại giao diện nghiên cứu từ khóa

Ngày 2026-12-04. Người dùng chọn hướng "bảng + khung bên" và cho làm luôn.

## Vì sao

Tên cụm và tên nhóm bị cắt chữ; ô chọn "chuyển cụm" lặp lại tên cụm dưới mỗi từ; bốn nút đầu trang trông ngang nhau; lý do của AI mở sẵn làm trang rất dài.

## Các hướng đã cân nhắc

| Hướng | Được | Mất |
|---|---|---|
| Bảng + khung bên (**chọn**) | Gọn, tên hiện đủ, quen với người dùng tool SEO | Nhiều code nhất |
| Thẻ cụm, bấm Sửa | Làm nhanh | Trang vẫn dài khi nhiều cụm |
| Một bảng kiểu Excel, chọn nhiều dòng | Hợp hàng trăm từ | Khó thấy tổng quan từng cụm |

## Thiết kế

- Đầu trang lượt chạy: trạng thái, thanh 4 bước, nút chính "Tải CSV", nút "Nhập lượt tìm", menu "Chạy lại" có giải thích từng việc.
- Ba tab: Cụm, Từ khóa, Ghi chú. Bảng chỉ để đọc, chữ tự xuống dòng.
- Bấm một dòng mở khung bên phải để sửa và xem lý do, bằng chứng.
- Dòng "Cần xem" có nút Giữ và Loại ngay trên bảng.
- Danh sách lượt và danh sách sản phẩm chuyển sang bảng cùng kiểu.
- Không đổi API, không thêm thư viện.
