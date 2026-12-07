# Dịch vụ viết bài (giai đoạn C)

Chỉ nghe trên máy (`127.0.0.1:4100`); web gọi qua Nest (cần Nest đang chạy để lấy catalog và chấm rule).

Từ thư mục gốc có thể chạy `npm run writer`. Prompt nằm trong `prompts/`, database ở `data/writer.db`, mỗi lần gọi AI được ghi vào bảng `ai_calls` (token, cache).

```bash
cd apps/writer
cp .env.example .env   # điền API_KEY và OPENCODE_API_KEY
uv sync
uv run uvicorn --factory writer.main:create_app --host 127.0.0.1 --port 4100
uv run pytest -q
```
