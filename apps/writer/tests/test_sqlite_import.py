import sqlite3

import mongomock
import pytest

from writer.sqlite_import import import_sqlite
from writer.store import Store


def old_database(tmp_path) -> str:
    """The oldest shape: no topic_snapshots table and none of the later columns."""
    path = str(tmp_path / "old.db")
    db = sqlite3.connect(path)
    db.executescript("""
        CREATE TABLE articles (id INTEGER PRIMARY KEY, focus_keyword TEXT, secondary_json TEXT, group_id INTEGER,
          intent TEXT, page_type TEXT, status TEXT, created_by TEXT, created_at TEXT, updated_at TEXT);
        CREATE TABLE versions (id INTEGER PRIMARY KEY, article_id INTEGER, kind TEXT, content_json TEXT,
          report_json TEXT, author TEXT, note TEXT, created_by TEXT, created_at TEXT);
        INSERT INTO articles VALUES (7, 'hộp', '["thùng"]', 1, 'informational', 'research', 'draft', 'u', 'x', 'x');
        INSERT INTO versions VALUES (20, 7, 'draft', '{"x": 1}', NULL, 'ai', 'n', 'u', 'x');
    """)
    db.commit()
    db.close()
    return path


def test_import_keeps_ids_and_continues_after_them(tmp_path):
    target = mongomock.MongoClient().db
    assert import_sqlite(old_database(tmp_path), target) == {"articles": 1, "versions": 1, "topic_snapshots": 0, "ai_calls": 0}
    store = Store(target)
    article = store.get_article(7)
    assert (article["secondary"], article["page_type"], article["research_mode"]) == (["thùng"], "blog", True)
    assert (article["intents"], article["facts"]) == (["informational"], "")
    assert store.get_version(20)["content"] == {"x": 1}
    assert store.create_article({"focus_keyword": "a", "group_id": 1}, "u") == 8
    assert store.add_version(7, "draft", {}, None, "ai", "n", "u") == 21


def test_import_refuses_a_database_that_has_data(tmp_path):
    target = mongomock.MongoClient().db
    path = old_database(tmp_path)
    import_sqlite(path, target)
    with pytest.raises(ValueError):
        import_sqlite(path, target)
