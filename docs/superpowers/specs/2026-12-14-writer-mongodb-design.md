# Writer lưu dữ liệu vào MongoDB

## Mục đích
Dữ liệu viết bài đang nằm trong `apps/writer/data/writer.db` trên một máy. Chuyển sang MongoDB Atlas để cả team dùng chung, cùng chỗ với dữ liệu của API.

## Mục tiêu và giới hạn
- `Store` giữ nguyên tên hàm, tham số, kiểu trả về. Web, Nest và các service của writer không đổi.
- ID bài và phiên bản vẫn là số tăng dần; 27 bài và 138 phiên bản cũ giữ nguyên ID.
- Không làm: khóa bài giữa nhiều máy (`try_lock` vẫn trong bộ nhớ), đồng bộ thời gian thực, phân quyền.

## Cách đã cân nhắc
1. **Viết lại `Store` bằng `pymongo` (đã chọn).** Sửa gọn trong một lớp.
2. Writer lưu qua API của Nest. Chỉ một nơi nối Mongo, nhưng thêm nhiều endpoint và chậm hơn.

## Thiết kế
- Cấu hình: `MONGODB_URI`, `MONGODB_DB` trong `apps/writer/.env` (cùng giá trị với `apps/api/.env`), thay `DATABASE_PATH`. Thiếu URI thì không khởi động.
- Collection: `writer_articles`, `writer_versions`, `writer_topic_snapshots`, `writer_ai_calls`, `writer_counters` (cấp ID bằng `findOneAndUpdate` + `$inc`).
- Document lưu giá trị JSON thật (không còn cột `*_json`). `source_json` vẫn là chuỗi vì service đọc/ghi chuỗi.
- Xóa bài thì xóa luôn phiên bản của bài.
- Index: `versions.article_id`; `articles.updated_at`.
- Chuyển dữ liệu: `scripts/sqlite_to_mongo.py`, chạy tay một lần. Đọc `writer.db` chỉ đọc, chịu được file cũ thiếu bảng/cột (file hiện tại chưa có `topic_snapshots`), đặt counter bằng ID lớn nhất, dừng nếu collection đã có dữ liệu. Giữ file `.db` làm sao lưu.
- Test: `mongomock` (dev dependency), không cần Mongo thật.
- Cập nhật `.env.example`, README của writer và dòng "database riêng" trong CLAUDE.md.

## Kiểm chứng
- `pytest` của writer qua hết.
- Chạy script, so số bài và phiên bản hai bên, mở một bài cũ trên web.
