import mongomock
import pytest

from writer.store import Store


def new_store() -> Store:
    return Store(mongomock.MongoClient().db)


def test_article_versions_round_trip():
    s = new_store()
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


def test_research_mode_round_trips_as_bool():
    s = new_store()
    article_id = s.create_article({"focus_keyword": "hộp", "group_id": 1, "research_mode": True}, "u")
    assert s.get_article(article_id)["research_mode"] is True
    s.update_article(article_id, research_mode=False)
    assert s.get_article(article_id)["research_mode"] is False


def test_generated_images_update_independently_for_same_article():
    s = new_store()
    article_id = s.create_article({"focus_keyword": "hộp", "draft_version_id": 3, "images": [
        {"shot": "A", "alt": "Ảnh A"}, {"shot": "B", "alt": "Ảnh B"},
    ]}, "u")

    assert s.set_generated_image(article_id, 0, 3, "A", "first", "gpt-image-2")
    assert s.set_generated_image(article_id, 1, 3, "B", "second", "grok-imagine-image")
    assert [image["generatedImageId"] for image in s.get_article(article_id)["images"]] == ["first", "second"]
    assert not s.set_generated_image(article_id, 0, 2, "A", "stale", "gpt-image-2")
    assert s.get_article(article_id)["images"][0]["generatedImageId"] == "first"


def test_list_filters_by_keyword_and_status():
    s = new_store()
    a = s.create_article({"focus_keyword": "Thùng Carton", "group_id": 36}, "u")
    s.create_article({"focus_keyword": "băng keo", "group_id": 35}, "u")
    assert [x["id"] for x in s.list_articles("thùng", None)] == [a]
    assert s.list_articles(None, "draft") == []
    assert len(s.list_articles(None, None)) == 2


def test_logs_calls():
    s = new_store()
    s.log_call("outline", "m", "abc", 10, 20, 5, 0, True, None)
    assert s.calls()[0]["cache_read_tokens"] == 5


def test_lock_is_exclusive():
    s = new_store()
    assert s.try_lock(1) and not s.try_lock(1)
    s.unlock(1)
    assert s.try_lock(1)


def test_add_version_for_a_missing_article_fails():
    with pytest.raises(ValueError):
        new_store().add_version(99, "outline", {}, None, "ai", "n", "u")


def test_connect_needs_a_uri():
    with pytest.raises(ValueError):
        Store.connect("", "seo")


def test_a_content_field_can_be_set_without_a_new_version():
    s = new_store()
    a = s.create_article({"focus_keyword": "x", "group_id": 1}, "u")
    v = s.add_version(a, "draft", {"draft": {"intro": "i"}}, None, "ai", "n", "u")
    s.set_content_field(v, "linkSuggestions", {"suggestions": [], "note": "", "versionId": v})
    content = s.get_version(v)["content"]
    assert content["linkSuggestions"]["versionId"] == v and content["draft"] == {"intro": "i"}
    assert len(s.list_versions(a)) == 1
