import sqlite3

from writer.store import Store

# The database shape before the writing v2 columns existed.
OLD_SCHEMA = """
CREATE TABLE articles (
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
CREATE TABLE ai_calls (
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


def test_columns_added_to_old_database(tmp_path):
    path = str(tmp_path / "old.db")
    db = sqlite3.connect(path)
    db.executescript(OLD_SCHEMA)
    db.close()
    s = Store(path)
    with s._db() as db:
        article_columns = {r["name"] for r in db.execute("PRAGMA table_info(articles)")}
        call_columns = {r["name"] for r in db.execute("PRAGMA table_info(ai_calls)")}
    assert {"facts", "competitor_run_id", "intents_json", "intent_layout"} <= article_columns
    assert "duration_ms" in call_columns


def test_research_page_type_migrates_to_blog_and_flag(tmp_path):
    path = str(tmp_path / "research.db")
    db = sqlite3.connect(path)
    db.executescript(OLD_SCHEMA)
    db.execute("INSERT INTO articles (focus_keyword, group_id, page_type, created_by, created_at, updated_at)"
               " VALUES ('hộp', 1, 'research', 'u', 'x', 'x')")
    db.commit()
    db.close()
    article = Store(path).get_article(1)
    assert (article["page_type"], article["research_mode"]) == ("blog", True)


def test_an_article_made_before_intents_reads_as_its_one_intent(tmp_path):
    path = str(tmp_path / "old.db")
    db = sqlite3.connect(path)
    db.executescript(OLD_SCHEMA)
    db.execute("INSERT INTO articles (focus_keyword, group_id, intent, created_by, created_at, updated_at)"
               " VALUES ('hộp', 1, 'informational', 'u', 'x', 'x')")
    db.commit()
    db.close()
    article = Store(path).get_article(1)
    assert (article["intents"], article["intent_layout"]) == (["informational"], "blocks")


def test_article_versions_round_trip(tmp_path):
    s = Store(str(tmp_path / "w.db"))
    a = s.create_article({"focus_keyword": "thùng carton", "group_id": 36, "secondary": ["hộp"]}, "u")
    art = s.get_article(a)
    assert (art["focus_keyword"], art["secondary"], art["status"], art["skips"]) == ("thùng carton", ["hộp"], "new", [])
    v = s.add_version(a, "outline", {"x": 1}, None, "ai", "AI lập dàn ý", "u")
    assert s.get_version(v)["content"] == {"x": 1}
    assert [x["id"] for x in s.list_versions(a)] == [v]
    assert "content" not in s.list_versions(a)[0]
    s.update_article(a, status="draft", skips=[{"ruleId": "WR-1", "quote": None, "reason": "đã xem"}])
    assert s.get_article(a)["skips"][0]["ruleId"] == "WR-1"
    s.delete_article(a)
    assert s.get_article(a) is None and s.get_version(v) is None


def test_research_mode_round_trips_as_bool(tmp_path):
    s = Store(str(tmp_path / "w.db"))
    article_id = s.create_article({"focus_keyword": "hộp", "group_id": 1, "research_mode": True}, "u")
    assert s.get_article(article_id)["research_mode"] is True
    s.update_article(article_id, research_mode=False)
    assert s.get_article(article_id)["research_mode"] is False


def test_list_filters_by_keyword_and_status(tmp_path):
    s = Store(str(tmp_path / "w.db"))
    a = s.create_article({"focus_keyword": "Thùng Carton", "group_id": 36}, "u")
    s.create_article({"focus_keyword": "băng keo", "group_id": 35}, "u")
    assert [x["id"] for x in s.list_articles("thùng", None)] == [a]
    assert s.list_articles(None, "draft") == []
    assert len(s.list_articles(None, None)) == 2


def test_logs_calls(tmp_path):
    s = Store(str(tmp_path / "w.db"))
    s.log_call("outline", "m", "abc", 10, 20, 5, 0, True, None)
    assert s.calls()[0]["cache_read_tokens"] == 5


def test_lock_is_exclusive(tmp_path):
    s = Store(str(tmp_path / "w.db"))
    assert s.try_lock(1) and not s.try_lock(1)
    s.unlock(1)
    assert s.try_lock(1)
