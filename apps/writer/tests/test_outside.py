import httpx

from writer.complete import fill_internal_links
from writer.outside import add_outside_link, external_targets, is_allowed

WINE = "https://en.wikipedia.org/wiki/Storage_of_wine"
SHOP = "https://shop-hop-go.vn/ruou"


def content(*texts, focus="hộp gỗ đựng rượu", links=()):
    return {"links": list(links), "draft": {"focusKeyword": focus, "sections": [
        {"heading": f"Mục {i}", "level": 2, "text": text} for i, text in enumerate(texts)]}}


def web(monkeypatch, pages=()):
    """Every page opens; the encyclopedia knows `pages`."""
    def get(url, params=None):
        if params is None:
            return httpx.Response(200)
        known = {p.lower(): p for p in pages}
        asked = params["titles"].split("|")
        return httpx.Response(200, json={"query": {
            "normalized": [{"from": t, "to": t[0].upper() + t[1:]} for t in asked],
            "pages": [{"title": known[t]} if t in known else {"title": t[0].upper() + t[1:], "missing": True} for t in asked]}})
    monkeypatch.setattr("writer.outside._get", get)


def test_a_trusted_source_of_the_article_is_cited_where_its_fact_belongs(monkeypatch):
    web(monkeypatch)
    article = {"focus_keyword": "hộp gỗ đựng rượu", "secondary": [], "research": {
        "sources": [{"url": SHOP, "title": "Shop hộp gỗ"}, {"url": WINE, "title": "Storage of wine - Wikipedia"}],
        "facts": [{"text": "Hộp gỗ rẻ.", "sourceUrl": SHOP},
                  {"text": "Rượu vang cất trong thùng gỗ để tránh ánh sáng.", "sourceUrl": WINE}]}}
    got = add_outside_link(content("Đo chai trước.", "Rượu vang kỵ ánh sáng, nên cất trong thùng gỗ."), article, [])
    assert got["links"] == [{"sectionIndex": 1, "anchor": "Storage of wine trên Wikipedia tiếng Anh", "url": WINE, "kind": "external"}]
    assert got["draft"]["sections"][1]["text"].endswith("thùng gỗ.\n\nTài liệu tham khảo: Storage of wine trên Wikipedia tiếng Anh.")
    assert is_allowed(WINE, set(), article) and not is_allowed(SHOP, set(), article)


def test_a_page_that_does_not_open_is_not_cited():
    article = {"focus_keyword": "hộp quà", "research": {
        "sources": [{"url": "https://wine.org/light", "title": "Storage of wine"}], "facts": [{"text": "Rượu vang tránh ánh sáng", "sourceUrl": "https://wine.org/light"}]}}
    assert add_outside_link(content("Rượu vang tránh ánh sáng."), article, []) is None


def test_the_allowed_list_links_words_already_there():
    allowed = external_targets('[{"title": "Túi giấy, Wikipedia tiếng Việt", "url": "https://vi.wikipedia.org/wiki/T"}]')
    got = add_outside_link(content("Chọn túi giấy theo định lượng.", focus="in túi giấy"), {"focus_keyword": "in túi giấy"}, allowed)
    assert got["links"][0]["anchor"] == "túi giấy"
    assert got["draft"]["sections"][0]["text"] == "Chọn túi giấy theo định lượng."


def test_the_encyclopedia_fills_in_with_the_longest_phrase_of_the_keyword(monkeypatch):
    web(monkeypatch, ["Rượu vang", "Rượu"])
    got = add_outside_link(content("Chai rượu cần vừa hộp."), {"focus_keyword": "hộp đựng rượu vang"}, [])
    assert got["links"][0]["anchor"] == "Rượu vang trên Wikipedia"
    assert got["links"][0]["url"] == "https://vi.wikipedia.org/wiki/R%C6%B0%E1%BB%A3u_vang"
    web(monkeypatch, ["Hộp", "Giá"])
    assert add_outside_link(content("Hộp giá rẻ."), {"focus_keyword": "hộp giá rẻ"}, []) is None


def test_an_article_with_an_outside_link_keeps_it():
    had = [{"sectionIndex": 0, "anchor": "a b", "url": WINE, "kind": "external"}]
    assert add_outside_link(content("a b", links=had), {"focus_keyword": "túi giấy"}, []) is None


def test_a_long_page_name_is_linked_whole():
    title = "Tại sao doanh nghiệp nên đầu tư in hộp thùng giấy đựng rượu?"
    target = {"targetId": "post:1", "title": title, "url": "https://h/1", "kind": "post"}
    got = fill_internal_links(content("So hộp giấy đựng rượu với hộp gỗ cho doanh nghiệp."), [target], "hộp gỗ đựng rượu")
    assert got["links"][0]["anchor"] == title[:-1]


def test_a_known_page_is_used_when_the_encyclopedia_does_not_answer():
    got = add_outside_link(content("Trà khô cần hộp kín.", focus="hộp đựng trà"), {"focus_keyword": "hộp đựng trà"}, [])
    assert got["links"][0]["url"] == "https://vi.wikipedia.org/wiki/Tr%C3%A0"
