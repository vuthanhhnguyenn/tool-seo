# Writer MongoDB Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** `apps/writer` lưu dữ liệu vào MongoDB thay SQLite.

**Architecture:** Viết lại `Store` trên một `pymongo` database; chữ ký các hàm công khai giữ nguyên. Một script chạy tay chuyển `writer.db` cũ sang.

**Tech Stack:** pymongo, mongomock (dev).

**Spec:** `docs/superpowers/specs/2026-12-14-writer-mongodb-design.md`

## Global Constraints
- Collection: `writer_articles`, `writer_versions`, `writer_topic_snapshots`, `writer_ai_calls`, `writer_counters`.
- ID là số nguyên tăng dần, lưu ở `_id`, trả ra là `id`.
- `apps/writer` đang có thay đổi chưa commit của người dùng: không commit, không đụng các file đó nếu không cần.
- Không in `MONGODB_URI` ra màn hình.

## Review Focus
- Bài tạo sau khi import phải nhận ID lớn hơn ID cũ.
- Chạy import lần hai phải dừng, không ghi đè.
- `writer.db` cũ thiếu bảng/cột vẫn import được.
- Thêm phiên bản cho bài đã xóa phải báo lỗi.
- Thiếu `MONGODB_URI` thì không khởi động được.

### Task 1: Store trên MongoDB
**Files:** `writer/store.py`, `writer/config.py`, `writer/main.py`, `scripts/bakeoff.py`, `pyproject.toml`, `uv.lock`, `tests/conftest.py`, `tests/test_store.py`, `tests/test_style.py`, `tests/test_snapshot.py`

**Produces:** `Store(db)`, `Store.connect(uri: str, name: str) -> Store`; `Settings.mongodb_uri: str = ""`, `Settings.mongodb_db: str = "seo"` (bỏ `database_path`).

- [ ] Test: bỏ ba test migrate cột SQLite; các test còn lại dùng `Store(mongomock.MongoClient().db)`; thêm `test_add_version_for_a_missing_article_fails` (`pytest.raises(ValueError)`) và `test_connect_needs_a_uri`.
- [ ] `uv run pytest` → FAIL.
- [ ] Viết `Store`. Giá trị JSON đi qua `json.loads(json.dumps(x))` như cũ (khóa thành chuỗi, không giữ tham chiếu).
- [ ] `uv run pytest` → PASS.

### Task 2: Script chuyển dữ liệu và tài liệu
**Files:** Create `writer/sqlite_import.py`, `scripts/sqlite_to_mongo.py`, `tests/test_sqlite_import.py`; Modify `.env.example`, `.env`, `README.md`, `../../CLAUDE.md`

**Produces:** `import_sqlite(path: str, db) -> dict[str, int]` (số dòng mỗi collection), `ValueError` nếu đích đã có bài/phiên bản/snapshot.

- [ ] Test: DB cũ tối thiểu (thiếu `topic_snapshots`, thiếu cột mới) → đúng ID, `create_article` sau đó nhận ID kế tiếp; `page_type='research'` thành `blog` + `research_mode`; chạy lần hai raise.
- [ ] `uv run pytest tests/test_sqlite_import.py` → FAIL, viết code, → PASS.
- [ ] Cập nhật env và tài liệu; chép `MONGODB_URI`, `MONGODB_DB` từ `apps/api/.env`.
- [ ] `uv run python scripts/sqlite_to_mongo.py` → 27 bài, 138 phiên bản; đọc lại qua `Store` và so từng bản với SQLite.
