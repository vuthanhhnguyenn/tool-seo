import httpx

from writer.complete import fill_internal_links
from writer.config import Settings
from writer.encyclopedia import without_encyclopedia
from writer.outside import add_outside_link, external_targets, is_allowed
from writer.reading import cited_sources

WINE = "https://wine.org/storage"
WIKI = "https://en.wikipedia.org/wiki/Storage_of_wine"
SHOP = "https://shop-hop-go.vn/ruou"


def content(*texts, focus="hộp gỗ đựng rượu", links=()):
    return {"links": list(links), "draft": {"focusKeyword": focus, "sections": [
        {"heading": f"Mục {i}", "level": 2, "text": text} for i, text in enumerate(texts)]}}


def web(monkeypatch):
    """Every page opens."""
    monkeypatch.setattr("writer.outside._get", lambda url: httpx.Response(200))


def test_a_trusted_source_of_the_article_is_cited_where_its_fact_belongs(monkeypatch):
    web(monkeypatch)
    article = {"focus_keyword": "hộp gỗ đựng rượu", "secondary": [], "research": {
        "sources": [{"url": SHOP, "title": "Shop hộp gỗ"}, {"url": WINE, "title": "Storage of wine"}],
        "facts": [{"text": "Hộp gỗ rẻ.", "sourceUrl": SHOP},
                  {"text": "Rượu vang cất trong thùng gỗ để tránh ánh sáng.", "sourceUrl": WINE}]}}
    got = add_outside_link(content("Đo chai trước.", "Rượu vang kỵ ánh sáng, nên cất trong thùng gỗ."), article, [])
    assert got["links"] == [{"sectionIndex": 1, "anchor": "Storage of wine", "url": WINE, "kind": "external"}]
    assert got["draft"]["sections"][1]["text"].endswith("thùng gỗ.\n\nTài liệu tham khảo: Storage of wine.")
    assert is_allowed(WINE, set(), article) and not is_allowed(SHOP, set(), article)


def test_a_page_that_does_not_open_is_not_cited():
    article = {"focus_keyword": "hộp quà", "research": {
        "sources": [{"url": "https://wine.org/light", "title": "Storage of wine"}], "facts": [{"text": "Rượu vang tránh ánh sáng", "sourceUrl": "https://wine.org/light"}]}}
    assert add_outside_link(content("Rượu vang tránh ánh sáng."), article, []) is None


def test_the_allowed_list_links_words_already_there():
    allowed = external_targets('[{"title": "Túi giấy, tài liệu kỹ thuật", "url": "https://paper.org/bag"}]')
    got = add_outside_link(content("Chọn túi giấy theo định lượng.", focus="in túi giấy"), {"focus_keyword": "in túi giấy"}, allowed)
    assert got["links"][0]["anchor"] == "túi giấy"
    assert got["draft"]["sections"][0]["text"] == "Chọn túi giấy theo định lượng."


def test_wikipedia_is_read_but_never_linked(monkeypatch):
    web(monkeypatch)
    article = {"focus_keyword": "hộp đựng rượu vang", "research": {
        "sources": [{"url": WIKI, "title": "Storage of wine"}], "facts": [{"text": "Rượu vang tránh ánh sáng", "sourceUrl": WIKI}]}}
    allowed = external_targets('[{"title": "Rượu vang", "url": "https://vi.wikipedia.org/wiki/R"}]')
    assert allowed == []
    assert add_outside_link(content("Rượu vang tránh ánh sáng."), article, allowed) is None
    assert not is_allowed(WIKI, {WIKI}, article)
    assert "wikipedia" not in Settings(_env_file=None, api_key="k" * 32, external_links=f'[{{"title": "a", "url": "{WIKI}"}}]').external_links.lower()
    row = {"title": "Wine", "domain": "en.wikipedia.org", "points": ["a"], "kind": "article", "origin": "foreign", "authoritative": True}
    reading = {"sources": [{**row, "url": WIKI}, {**row, "url": WINE}], "synthesis": {}}
    assert [s["url"] for s in cited_sources(reading)] == [WINE]


def test_an_article_saved_with_a_wikipedia_link_loses_it_and_its_note():
    note = "\n\nTài liệu tham khảo: Storage of wine trên Wikipedia tiếng Anh."
    kept = {"sectionIndex": 0, "anchor": "hộp", "url": "https://hupuna.com/a", "kind": "internal"}
    had = [kept, {"sectionIndex": 1, "anchor": "Storage of wine trên Wikipedia tiếng Anh", "url": WIKI, "kind": "external"}]
    got = without_encyclopedia(content("Một hộp.", "Theo Wikipedia thì đúng." + note, links=had))
    assert got["links"] == [kept]
    assert [s["text"] for s in got["draft"]["sections"]] == ["Một hộp.", "Theo Wikipedia thì đúng."]
    outline = {"outline": {"sections": [{"heading": "a", "linkTargets": [{"url": WIKI}, {"url": WINE}]}, {"heading": "b"}]}}
    assert without_encyclopedia(outline)["outline"]["sections"] == [{"heading": "a", "linkTargets": [{"url": WINE}]}, {"heading": "b"}]


def test_an_article_with_an_outside_link_keeps_it():
    had = [{"sectionIndex": 0, "anchor": "a b", "url": WINE, "kind": "external"}]
    assert add_outside_link(content("a b", links=had), {"focus_keyword": "túi giấy"}, []) is None


def test_a_long_page_name_is_linked_whole():
    title = "Tại sao doanh nghiệp nên đầu tư in hộp thùng giấy đựng rượu?"
    target = {"targetId": "post:1", "title": title, "url": "https://h/1", "kind": "post"}
    got = fill_internal_links(content("So hộp giấy đựng rượu với hộp gỗ cho doanh nghiệp."), [target], "hộp gỗ đựng rượu")
    assert got["links"][0]["anchor"] == title[:-1]
