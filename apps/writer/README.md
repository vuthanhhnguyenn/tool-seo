# Dịch vụ viết bài (giai đoạn C)

Chỉ nghe trên máy (`127.0.0.1:4100`); web gọi qua Nest (cần Nest đang chạy để lấy catalog và chấm rule).

Từ thư mục gốc có thể chạy `npm run writer`. Prompt nằm trong `prompts/`, dữ liệu nằm trong MongoDB (`MONGODB_URI`, `MONGODB_DB`, các collection `writer_*`), mỗi lần gọi AI được ghi vào `writer_ai_calls` (token, cache). Chuyển dữ liệu SQLite cũ một lần: `uv run python scripts/sqlite_to_mongo.py`.

Model theo tác vụ đặt bằng `MODEL_PLANNING` (dàn ý), `MODEL_WRITING` (viết mục), `MODEL_POLISH` (biên tập, rà cả bài) và `MODEL_LIGHT` (việc nhỏ). `WRITER_CONCURRENCY` (mặc định 4) là số phần viết cùng lúc; hạ xuống nếu nhà cung cấp hay báo quá tải.

```bash
cd apps/writer
cp .env.example .env   # điền API_KEY và OPENCODE_API_KEY
uv sync
uv run uvicorn --factory writer.main:create_app --host 127.0.0.1 --port 4100
uv run pytest -q
```
