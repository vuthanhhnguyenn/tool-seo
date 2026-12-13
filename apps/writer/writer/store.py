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
  intents_json TEXT NOT NULL DEFAULT '[]',
  intent_layout TEXT NOT NULL DEFAULT 'blocks',
  page_type TEXT NOT NULL DEFAULT 'blog',
  source_url TEXT,
  source_json TEXT,
  research_mode INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  facts TEXT NOT NULL DEFAULT '',
  research_json TEXT,
  competitor_run_id INTEGER,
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
CREATE TABLE IF NOT EXISTS topic_snapshots (
  snapshot_id TEXT PRIMARY KEY,
  digest TEXT NOT NULL,
  content_json TEXT NOT NULL,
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
  duration_ms INTEGER,
  ok INTEGER NOT NULL,
  error TEXT,
  created_at TEXT NOT NULL
);
"""

# Python name -> column name for the JSON columns.
JSON_COLUMNS = {"secondary": "secondary_json", "questions": "questions_json", "skips": "skips_json", "images": "images_json", "style": "style_json", "intents": "intents_json", "research": "research_json"}
PLAIN_COLUMNS = {
    "focus_keyword", "group_id", "intent", "intent_layout", "page_type", "research_mode", "notes", "status",
    "outline_version_id", "draft_version_id", "approved_version_id",
    "facts", "competitor_run_id", "source_url", "source_json",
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
        raw = data.pop(column)
        data[name] = json.loads(raw) if raw is not None else None
    data["research_mode"] = bool(data["research_mode"])
    raw_source = data.get("source_json")
    data["source"] = json.loads(raw_source) if raw_source else None
    # An article made before several intents existed has an empty list: its one intent.
    if not data["intents"]:
        data["intents"] = [data["intent"]]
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
            articles = {r["name"] for r in db.execute("PRAGMA table_info(articles)")}
            if "style_json" not in articles:
                db.execute("ALTER TABLE articles ADD COLUMN style_json TEXT NOT NULL DEFAULT '{}'")
            # Databases made before the writing architecture v2 columns existed.
            if "facts" not in articles:
                db.execute("ALTER TABLE articles ADD COLUMN facts TEXT NOT NULL DEFAULT ''")
            if "research_json" not in articles:
                db.execute("ALTER TABLE articles ADD COLUMN research_json TEXT")
            if "competitor_run_id" not in articles:
                db.execute("ALTER TABLE articles ADD COLUMN competitor_run_id INTEGER")
            # Databases made before an article could have several intents.
            if "intents_json" not in articles:
                db.execute("ALTER TABLE articles ADD COLUMN intents_json TEXT NOT NULL DEFAULT '[]'")
            if "intent_layout" not in articles:
                db.execute("ALTER TABLE articles ADD COLUMN intent_layout TEXT NOT NULL DEFAULT 'blocks'")
            if "research_mode" not in articles:
                db.execute("ALTER TABLE articles ADD COLUMN research_mode INTEGER NOT NULL DEFAULT 0")
            if "source_url" not in articles:
                db.execute("ALTER TABLE articles ADD COLUMN source_url TEXT")
            if "source_json" not in articles:
                db.execute("ALTER TABLE articles ADD COLUMN source_json TEXT")
            db.execute("UPDATE articles SET page_type = 'blog', research_mode = 1 WHERE page_type = 'research'")
            if "duration_ms" not in {r["name"] for r in db.execute("PRAGMA table_info(ai_calls)")}:
                db.execute("ALTER TABLE ai_calls ADD COLUMN duration_ms INTEGER")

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
        frozen_content = json.loads(json.dumps(content, ensure_ascii=False))
        with self._db() as db:
            cursor = db.execute(
                "INSERT INTO versions (article_id, kind, content_json, report_json, author, note, created_by, created_at)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    article_id, kind, json.dumps(frozen_content, ensure_ascii=False),
                    None if report is None else json.dumps(report, ensure_ascii=False),
                    author, note, user, now(),
                ),
            )
            version_id = cursor.lastrowid
            snapshot = frozen_content.get("snapshot")
            if kind == "outline" and isinstance(snapshot, dict) and snapshot.get("outlineVersionId") is None:
                snapshot["outlineVersionId"] = version_id
                db.execute("UPDATE versions SET content_json = ? WHERE id = ?", (json.dumps(frozen_content, ensure_ascii=False), version_id))
            return version_id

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

    def save_topic_snapshot(self, snapshot: dict) -> dict:
        snapshot_id, digest = snapshot["snapshotId"], snapshot["digest"]
        content = json.dumps(snapshot, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        with self._db() as db:
            row = db.execute("SELECT digest, content_json FROM topic_snapshots WHERE snapshot_id = ?", (snapshot_id,)).fetchone()
            if row:
                if row["digest"] != digest:
                    raise ValueError("Snapshot ID đã thuộc nội dung khác")
                return json.loads(row["content_json"])
            db.execute(
                "INSERT INTO topic_snapshots (snapshot_id, digest, content_json, created_at) VALUES (?, ?, ?, ?)",
                (snapshot_id, digest, content, now()),
            )
        return json.loads(content)

    def get_topic_snapshot(self, snapshot_id: str) -> dict | None:
        with self._db() as db:
            row = db.execute("SELECT content_json FROM topic_snapshots WHERE snapshot_id = ?", (snapshot_id,)).fetchone()
        return json.loads(row["content_json"]) if row else None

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
                 cache_read: int | None, cache_write: int | None, ok: bool, error: str | None,
                 duration_ms: int | None = None) -> None:
        with self._db() as db:
            db.execute(
                "INSERT INTO ai_calls (task, model, prompt_version, input_tokens, output_tokens, cache_read_tokens,"
                " cache_write_tokens, duration_ms, ok, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (task, model, prompt_version, input_tokens, output_tokens, cache_read, cache_write, duration_ms, int(ok), error, now()),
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
