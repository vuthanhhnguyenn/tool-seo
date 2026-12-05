import json
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  focus_keyword TEXT NOT NULL,
  secondary_json TEXT NOT NULL DEFAULT '[]',
  questions_json TEXT NOT NULL DEFAULT '[]',
  group_id INTEGER NOT NULL,
  intent TEXT NOT NULL DEFAULT 'commercial',
  page_type TEXT NOT NULL DEFAULT 'blog',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  outline_version_id INTEGER,
  draft_version_id INTEGER,
  approved_version_id INTEGER,
  skips_json TEXT NOT NULL DEFAULT '[]',
  images_json TEXT NOT NULL DEFAULT '[]',
  style_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  content_json TEXT NOT NULL,
  report_json TEXT,
  author TEXT NOT NULL,
  note TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cache_read_tokens INTEGER,
  cache_write_tokens INTEGER,
  ok INTEGER NOT NULL,
  error TEXT,
  created_at TEXT NOT NULL
);
"""

# Python name -> column name for the JSON columns.
JSON_COLUMNS = {"secondary": "secondary_json", "questions": "questions_json", "skips": "skips_json", "images": "images_json", "style": "style_json"}
PLAIN_COLUMNS = {
    "focus_keyword", "group_id", "intent", "page_type", "notes", "status",
    "outline_version_id", "draft_version_id", "approved_version_id",
}


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _columns(fields: dict) -> dict:
    out = {}
    for name, value in fields.items():
        if name in JSON_COLUMNS:
            out[JSON_COLUMNS[name]] = json.dumps(value, ensure_ascii=False)
        elif name in PLAIN_COLUMNS:
            out[name] = value
        else:
            raise ValueError(f"Unknown article field: {name}")
    return out


def _article(row: sqlite3.Row) -> dict:
    data = dict(row)
    for name, column in JSON_COLUMNS.items():
        data[name] = json.loads(data.pop(column))
    return data


class Store:
    def __init__(self, path: str):
        self.path = path
        if path != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._busy: set[int] = set()
        self._guard = threading.Lock()
        with self._db() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript(SCHEMA)
            # Databases made before writing options existed.
            if "style_json" not in {r["name"] for r in db.execute("PRAGMA table_info(articles)")}:
                db.execute("ALTER TABLE articles ADD COLUMN style_json TEXT NOT NULL DEFAULT '{}'")

    @contextmanager
    def _db(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            with db:
                yield db
        finally:
            db.close()

    def create_article(self, fields: dict, user: str) -> int:
        columns = _columns(fields) | {"created_by": user, "created_at": now(), "updated_at": now()}
        names = ", ".join(columns)
        marks = ", ".join("?" for _ in columns)
        with self._db() as db:
            return db.execute(f"INSERT INTO articles ({names}) VALUES ({marks})", list(columns.values())).lastrowid

    def get_article(self, article_id: int) -> dict | None:
        with self._db() as db:
            row = db.execute("SELECT * FROM articles WHERE id = ?", (article_id,)).fetchone()
        return _article(row) if row else None

    def list_articles(self, q: str | None, status: str | None) -> list[dict]:
        with self._db() as db:
            rows = db.execute("SELECT * FROM articles ORDER BY updated_at DESC, id DESC").fetchall()
        items = [_article(r) for r in rows]
        # SQLite's LIKE does not fold Vietnamese letters, so the filter is done here.
        wanted = (q or "").strip().casefold()
        return [
            a for a in items
            if (not wanted or wanted in a["focus_keyword"].casefold()) and (not status or a["status"] == status)
        ]

    def update_article(self, article_id: int, **fields) -> None:
        columns = _columns(fields) | {"updated_at": now()}
        assignments = ", ".join(f"{name} = ?" for name in columns)
        with self._db() as db:
            db.execute(f"UPDATE articles SET {assignments} WHERE id = ?", [*columns.values(), article_id])

    def delete_article(self, article_id: int) -> None:
        with self._db() as db:
            db.execute("DELETE FROM articles WHERE id = ?", (article_id,))

    def add_version(self, article_id: int, kind: str, content: dict, report: dict | None, author: str, note: str, user: str) -> int:
        with self._db() as db:
            return db.execute(
                "INSERT INTO versions (article_id, kind, content_json, report_json, author, note, created_by, created_at)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    article_id, kind, json.dumps(content, ensure_ascii=False),
                    None if report is None else json.dumps(report, ensure_ascii=False),
                    author, note, user, now(),
                ),
            ).lastrowid

    def get_version(self, version_id: int) -> dict | None:
        with self._db() as db:
            row = db.execute("SELECT * FROM versions WHERE id = ?", (version_id,)).fetchone()
        if not row:
            return None
        data = dict(row)
        data["content"] = json.loads(data.pop("content_json"))
        report = data.pop("report_json")
        data["report"] = None if report is None else json.loads(report)
        return data

    def set_report(self, version_id: int, report: dict) -> None:
        with self._db() as db:
            db.execute("UPDATE versions SET report_json = ? WHERE id = ?", (json.dumps(report, ensure_ascii=False), version_id))

    def list_versions(self, article_id: int) -> list[dict]:
        with self._db() as db:
            rows = db.execute(
                "SELECT id, article_id, kind, author, note, created_by, created_at FROM versions"
                " WHERE article_id = ? ORDER BY id DESC",
                (article_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    def log_call(self, task: str, model: str, prompt_version: str, input_tokens: int | None, output_tokens: int | None,
                 cache_read: int | None, cache_write: int | None, ok: bool, error: str | None) -> None:
        with self._db() as db:
            db.execute(
                "INSERT INTO ai_calls (task, model, prompt_version, input_tokens, output_tokens, cache_read_tokens,"
                " cache_write_tokens, ok, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (task, model, prompt_version, input_tokens, output_tokens, cache_read, cache_write, int(ok), error, now()),
            )

    def calls(self) -> list[dict]:
        with self._db() as db:
            return [dict(r) for r in db.execute("SELECT * FROM ai_calls ORDER BY id").fetchall()]

    def try_lock(self, article_id: int) -> bool:
        """One AI job per article at a time (double click, two tabs)."""
        with self._guard:
            if article_id in self._busy:
                return False
            self._busy.add(article_id)
            return True

    def unlock(self, article_id: int) -> None:
        with self._guard:
            self._busy.discard(article_id)
