from writer.store import Store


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
