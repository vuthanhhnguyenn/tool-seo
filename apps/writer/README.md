# Dịch vụ viết bài (giai đoạn C)

Chỉ nghe trên máy (`127.0.0.1:4100`); web gọi qua Nest.

```bash
cd apps/writer
cp .env.example .env   # điền API_KEY và CLAUDE_API
uv sync
uv run uvicorn --factory writer.main:create_app --host 127.0.0.1 --port 4100
uv run pytest -q
```
