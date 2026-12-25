from fakes import HEADERS
from test_draft import ready
from test_export import written

from writer.be_client import BeError
from writer.rename_keyword import swap

OLD, NEW = "phần mền gộp zalo", "phần mềm gộp zalo"


def test_swap_keeps_capitals_and_renames_the_slug_but_no_longer_words():
    doc = {"title": "Phần mền gộp zalo là gì", "slug": "phan-men-gop-zalo-la-gi", "sections": [{"text": "Dùng phần mền gộp Zalo. phần mền gộp zaloo", "n": 3}]}
    assert swap(doc, OLD, NEW) == {
        "title": "Phần mềm gộp zalo là gì", "slug": "phan-mem-gop-zalo-la-gi",
        "sections": [{"text": "Dùng phần mềm gộp zalo. phần mền gộp zaloo", "n": 3}]}


def rename(client, article, keyword):
    return client.put(f"/writing/articles/{article}/keyword", json={"focusKeyword": keyword}, headers=HEADERS)


def test_renaming_changes_the_outline_and_the_text(client, llm, store, be):
    article = written(client, llm, store, be)
    got = rename(client, article, "hộp  carton").json()
    assert got["focusKeyword"] == got["draft"]["draft"]["focusKeyword"] == got["outline"]["outline"]["focusKeyword"] == "hộp carton"
    texts = got["draft"]["draft"]["intro"] + "".join(s["text"] for s in got["draft"]["draft"]["sections"])
    assert "thùng carton" not in texts.lower()
    assert got["status"] == "draft"


def test_a_failed_check_leaves_the_article_as_it_was(client, llm, store, be, monkeypatch):
    article = ready(client, llm, store)
    before = store.get_article(article)

    def broken(*args, **kwargs):
        raise BeError("hỏng")

    monkeypatch.setattr("writer.outline_service.OutlineService.save", broken)
    assert rename(client, article, "hộp carton").status_code == 502
    after = store.get_article(article)
    assert {k: after[k] for k in ("focus_keyword", "status", "outline_version_id")} == {k: before[k] for k in ("focus_keyword", "status", "outline_version_id")}
