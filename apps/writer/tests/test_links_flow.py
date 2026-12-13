import json

from fakes import HEADERS
from test_edit import post, put_links, read, written

TARGETS = [
    {"id": "post:0", "title": "Hộp carton 5 lớp", "url": "https://x.vn/5-lop/", "kind": "post"},
    {"id": "product:7", "title": "Hộp carton nắp gài", "url": "https://x.vn/sp/nap-gai/", "kind": "product"},
]


def pick(index, anchor, target):
    return {"sectionIndex": index, "anchor": anchor, "targetId": target, "reason": "Người đọc cần xem thêm."}


def suggest(client, article):
    return client.post(f"/writing/articles/{article}/draft/links/suggest", headers=HEADERS).json()


def test_suggests_the_valid_picks_and_drops_a_target_the_ai_invented(client, llm, store, be):
    article = written(client, llm, store, be)
    be.targets = TARGETS
    versions = len(store.list_versions(article))
    before = read(client, article)["draft"]
    llm.answers = [{"links": [pick(0, "Hộp dày 3 lớp", "post:0"), pick(0, "Bạn dễ đóng gói", "product:7"), pick(1, "Mục hai", "post:99")]}]
    got = suggest(client, article)
    assert [(s["sectionIndex"], s["anchor"], s["url"], s["kind"]) for s in got["suggestions"]] == [
        (0, "Hộp dày 3 lớp", "https://x.vn/5-lop/", "internal"),
        (0, "Bạn dễ đóng gói", "https://x.vn/sp/nap-gai/", "internal"),
    ]
    assert got["suggestions"][0]["title"] == "Hộp carton 5 lớp" and got["suggestions"][0]["reason"]
    assert read(client, article)["draft"] == before and len(store.list_versions(article)) == versions


def test_no_candidate_pages_means_no_ai_call(client, llm, store, be):
    article = written(client, llm, store, be)
    be.targets = []
    got = suggest(client, article)
    assert got == {"suggestions": [], "note": "Không có trang để link"} and llm.asked == []


def test_asks_the_site_for_pages_about_the_keywords(client, llm, store, be):
    article = written(client, llm, store, be)
    be.targets = TARGETS
    llm.answers = [{"links": []}]
    got = suggest(client, article)
    assert got["note"] == "AI không thấy chỗ hợp lý để link"
    assert read(client, article)["focusKeyword"] in be.link_calls[-1]


def test_external_links_come_only_from_the_settings(client, llm, store, be):
    article = written(client, llm, store, be)
    be.targets = TARGETS
    ask = {"links": [pick(0, "Hộp dày 3 lớp", "ext:0")]}
    llm.answers = [ask]
    assert suggest(client, article)["suggestions"] == []
    client.app.state.settings.external_links = json.dumps([{"title": "Tiêu chuẩn bao bì", "url": "https://tcvn.gov.vn/bao-bi/"}])
    llm.answers = [ask]
    got = suggest(client, article)["suggestions"]
    assert [(s["url"], s["kind"]) for s in got] == [("https://tcvn.gov.vn/bao-bi/", "external")]
    assert "ext:0" in llm.asked[-1][1]


def test_a_broken_external_list_is_ignored(client, llm, store, be):
    article = written(client, llm, store, be)
    be.targets = TARGETS
    client.app.state.settings.external_links = "không phải json"
    llm.answers = [{"links": [pick(0, "Hộp dày 3 lớp", "post:0")]}]
    assert len(suggest(client, article)["suggestions"]) == 1


def test_links_already_chosen_are_not_suggested_again(client, llm, store, be):
    article = written(client, llm, store, be)
    be.targets = TARGETS
    put_links(client, article, [{"sectionIndex": 0, "anchor": "Hộp dày 3 lớp", "url": "https://x.vn/5-lop/", "kind": "internal"}])
    llm.answers = [{"links": [pick(0, "Bạn dễ đóng gói", "post:0")]}]
    assert suggest(client, article)["suggestions"] == []
