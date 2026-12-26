import json

from fakes import HEADERS
from test_edit import post, put_links, read, written
from test_draft import generate, ready

from writer.llm import LlmError

TARGETS = [
    {"id": "post:0", "title": "Hộp carton 5 lớp", "url": "https://x.vn/5-lop/", "kind": "post"},
    {"id": "product:7", "title": "Hộp carton nắp gài", "url": "https://x.vn/sp/nap-gai/", "kind": "product"},
]


def pick(index, anchor, target):
    return {"sectionIndex": index, "anchor": anchor, "targetId": target, "reason": "Người đọc cần xem thêm."}


def suggest(client, article):
    return client.post(f"/writing/articles/{article}/draft/links/suggest", headers=HEADERS).json()


def update_outline_targets(store, article, per_section):
    record = store.get_version(store.get_article(article)["outline_version_id"])
    content = record["content"]
    for index, section in enumerate(content["outline"]["sections"]):
        targets = per_section[index] if index < len(per_section) else None
        if targets is None:
            section.pop("linkTargets", None)
        else:
            section["linkTargets"] = targets
    version = store.add_version(article, "outline", content, record["report"], "user", "Test link targets", "test")
    store.update_article(article, outline_version_id=version)


def test_suggests_the_valid_picks_and_drops_a_target_the_ai_invented(client, llm, store, be):
    article = written(client, llm, store, be)
    update_outline_targets(store, article, [None, None])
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
    update_outline_targets(store, article, [None, None])
    be.targets = []
    got = suggest(client, article)
    assert got == {"suggestions": [], "note": "Không có trang để link"} and llm.asked == []


def test_asks_the_site_for_pages_about_the_keywords(client, llm, store, be):
    article = written(client, llm, store, be)
    update_outline_targets(store, article, [None, None])
    be.targets = TARGETS
    llm.answers = [{"links": []}]
    got = suggest(client, article)
    assert got["note"] == "AI không thấy chỗ hợp lý để link"
    assert read(client, article)["focusKeyword"] in be.link_calls[-1]


def test_external_links_come_only_from_the_settings(client, llm, store, be):
    article = written(client, llm, store, be)
    update_outline_targets(store, article, [None, None])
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
    update_outline_targets(store, article, [None, None])
    be.targets = TARGETS
    client.app.state.settings.external_links = "không phải json"
    llm.answers = [{"links": [pick(0, "Hộp dày 3 lớp", "post:0")]}]
    assert len(suggest(client, article)["suggestions"]) == 1


def test_links_already_chosen_are_not_suggested_again(client, llm, store, be):
    article = written(client, llm, store, be)
    update_outline_targets(store, article, [None, None])
    be.targets = TARGETS
    put_links(client, article, [{"sectionIndex": 0, "anchor": "Hộp dày 3 lớp", "url": "https://x.vn/5-lop/", "kind": "internal"}])
    llm.answers = [{"links": [pick(0, "Bạn dễ đóng gói", "post:0")]}]
    assert suggest(client, article)["suggestions"] == []


def test_planned_internal_and_external_targets_stay_in_their_section_and_are_not_auto_saved(client, llm, store, be):
    article = written(
        client, llm, store, be,
        parts=[["Hộp dày 3 lớp. Hướng dẫn đo thùng carton rất hữu ích."], ["Mục hai."], ["Mở bài."]],
    )
    internal = {"targetId": "post:0", "title": "Hộp dày 3 lớp", "url": "https://x.vn/5-lop/", "kind": "post"}
    external = {"targetId": "ext:0", "title": "Hướng dẫn đo thùng carton", "url": "https://example.org/measure", "kind": "external"}
    update_outline_targets(store, article, [[internal, external], []])
    client.app.state.settings.external_links = json.dumps([{"title": external["title"], "url": external["url"]}])
    before_calls = len(be.link_calls)

    got = suggest(client, article)

    assert {(s["targetId"], s["sectionIndex"], s["kind"]) for s in got["suggestions"]} == {
        ("post:0", 0, "internal"), ("ext:0", 0, "external"),
    }
    assert all(s["start"] < s["end"] and s["versionId"] == read(client, article)["draftVersionId"] for s in got["suggestions"])
    assert len(be.link_calls) == before_calls and llm.asked == []
    assert read(client, article)["draft"]["links"] == []


def test_explicit_empty_outline_targets_do_not_fall_back_to_catalog(client, llm, store, be):
    article = written(client, llm, store, be)
    update_outline_targets(store, article, [[], []])
    be.targets = TARGETS
    before_calls = len(be.link_calls)

    got = suggest(client, article)

    assert got == {"suggestions": [], "note": "Không có trang để link"}
    assert len(be.link_calls) == before_calls and llm.asked == []


def test_planned_external_target_is_revalidated_before_suggesting_and_saving(client, llm, store, be):
    article = written(client, llm, store, be)
    external = {"targetId": "ext:0", "title": "Tiêu chuẩn bao bì", "url": "https://tcvn.gov.vn/bao-bi/", "kind": "external"}
    update_outline_targets(store, article, [[external], []])
    client.app.state.settings.external_links = "[]"
    before_calls = len(be.link_calls)

    assert suggest(client, article)["suggestions"] == []
    assert len(be.link_calls) == before_calls and llm.asked == []

    response = client.put(
        f"/writing/articles/{article}/draft/links",
        json={"links": [{
            "sectionIndex": 0, "targetId": "ext:0", "anchor": "Hộp dày 3 lớp",
            "url": external["url"], "kind": "external",
        }]},
        headers=HEADERS,
    )
    assert response.status_code == 409 and response.json()["code"] == "LINK_TARGET_STALE"


def test_planned_saves_validate_new_links_but_keep_and_remove_legacy_links(client, llm, store, be):
    article = written(client, llm, store, be)
    update_outline_targets(store, article, [None, None])
    legacy = {"sectionIndex": 1, "anchor": "Mục hai", "url": "https://x.vn/legacy/", "kind": "internal"}
    assert client.put(
        f"/writing/articles/{article}/draft/links", json={"links": [legacy]}, headers=HEADERS,
    ).status_code == 200

    target = {"targetId": "post:0", "title": "Hộp carton 5 lớp", "url": "https://x.vn/5-lop/", "kind": "post"}
    update_outline_targets(store, article, [[target], []])
    current = read(client, article)
    valid = {
        "sectionIndex": 0, "targetId": "post:0", "anchor": "Hộp dày 3 lớp", "quote": "Hộp dày 3 lớp.",
        "start": 0, "end": len("Hộp dày 3 lớp"), "versionId": current["draftVersionId"],
        "url": target["url"], "kind": "internal",
    }
    kept = client.put(
        f"/writing/articles/{article}/draft/links", json={"links": [legacy, valid]}, headers=HEADERS,
    )
    assert kept.status_code == 200
    saved = read(client, article)["draft"]["links"]
    assert saved[0] == legacy and saved[1]["targetId"] == "post:0"

    stale_version = {**valid, "anchor": "Bạn dễ đóng gói", "quote": "Hộp dày 3 lớp. Bạn dễ đóng gói.",
                     "start": len("Hộp dày 3 lớp. "), "end": len("Hộp dày 3 lớp. Bạn dễ đóng gói"),
                     "versionId": current["draftVersionId"]}
    stale = client.put(
        f"/writing/articles/{article}/draft/links", json={"links": [legacy, valid, stale_version]}, headers=HEADERS,
    )
    assert stale.status_code == 409 and stale.json()["code"] == "LINKS_STALE"

    unplanned = {**valid, "targetId": "post:99", "url": "https://x.vn/unplanned/", "versionId": None}
    wrong_target = client.put(
        f"/writing/articles/{article}/draft/links", json={"links": [legacy, valid, unplanned]}, headers=HEADERS,
    )
    assert wrong_target.status_code == 409 and wrong_target.json()["code"] == "LINK_TARGET_STALE"

    removed = client.put(
        f"/writing/articles/{article}/draft/links", json={"links": [valid]}, headers=HEADERS,
    )
    assert removed.status_code == 200 and [link["targetId"] for link in read(client, article)["draft"]["links"]] == ["post:0"]


def stored_suggestions(store, article):
    version = store.get_version(store.get_article(article)["draft_version_id"])
    return version["id"], version["content"].get("linkSuggestions")


def test_generate_stores_link_suggestions_on_the_final_version(client, llm, store, be):
    article = ready(client, llm, store)
    update_outline_targets(store, article, [None, None])
    be.targets = TARGETS
    llm.streams = [["Hộp dày 3 lớp. Bạn dễ đóng gói."], ["Mục hai."], ["Mở bài."]]
    llm.answers = [{"links": [pick(0, "Hộp dày 3 lớp", "post:0")]}]
    versions = len(store.list_versions(article))
    got = generate(client, article)
    assert any(n == "status" and "gợi ý liên kết" in d["message"] for n, d in got)
    assert got[-1][0] == "done"
    version_id, stored = stored_suggestions(store, article)
    assert stored["versionId"] == version_id and len(stored["suggestions"]) >= 1
    assert stored["suggestions"][0]["versionId"] == version_id
    assert len(store.list_versions(article)) == versions + 1
    assert read(client, article)["draft"]["linkSuggestions"]["versionId"] == version_id


def test_a_failing_suggestion_step_never_fails_the_draft(client, llm, store, be):
    article = ready(client, llm, store)
    update_outline_targets(store, article, [None, None])
    be.targets = TARGETS
    llm.streams = [["Hộp dày 3 lớp. Bạn dễ đóng gói."], ["Mục hai."], ["Mở bài."]]
    llm.answers = [LlmError("hỏng")]
    got = generate(client, article)
    assert got[-1][0] == "done" and not any(n == "error" for n, _ in got)
    assert stored_suggestions(store, article)[1] is None
    assert store.get_article(article)["draft_version_id"]


def test_strong_internal_links_are_inserted_after_writing_and_can_be_removed(client, llm, store, be):
    article = ready(client, llm, store)
    update_outline_targets(store, article, [None, None])
    be.targets = TARGETS
    llm.streams = [["Mở mục. Nên dùng hộp carton nắp gài khi gửi hàng."], ["Mục hai."], ["Mở bài."]]
    llm.answers = [{"links": []}]
    generate(client, article)
    links = read(client, article)["draft"]["links"]
    assert [(l["anchor"], l["url"]) for l in links] == [("hộp carton nắp gài", "https://x.vn/sp/nap-gai/")]
    put_links(client, article, [])
    assert read(client, article)["draft"]["links"] == []


def test_no_suggestions_are_computed_when_the_outline_turned_links_off(client, llm, store, be):
    article = ready(client, llm, store)
    update_outline_targets(store, article, [None, None])
    store.update_article(article, style={"addLinks": False})
    be.targets = TARGETS
    llm.streams = [["Hộp dày 3 lớp. Bạn dễ đóng gói."], ["Mục hai."], ["Mở bài."]]
    llm.answers = [{"links": [pick(0, "Hộp dày 3 lớp", "post:0")]}]
    calls = len(be.link_calls)
    got = generate(client, article)
    assert got[-1][0] == "done"
    assert stored_suggestions(store, article)[1] is None
    assert len(be.link_calls) == calls and llm.answers


def test_accepting_one_suggestion_keeps_the_others_for_the_new_version(client, llm, store, be):
    article = ready(client, llm, store)
    update_outline_targets(store, article, [None, None])
    be.targets = TARGETS
    llm.streams = [["Hộp dày 3 lớp. Bạn dễ đóng gói."], ["Mục hai."], ["Mở bài."]]
    llm.answers = [{"links": [pick(0, "Hộp dày 3 lớp", "post:0")]}]
    generate(client, article)
    old_id, stored = stored_suggestions(store, article)
    other = {**stored["suggestions"][0], "anchor": "Bạn dễ đóng gói", "url": "https://x.vn/khac/"}
    store.set_content_field(old_id, "linkSuggestions", {**stored, "suggestions": [stored["suggestions"][0], other]})
    accepted = stored["suggestions"][0]
    link = {k: accepted[k] for k in accepted if k not in ("reason",)}
    assert "versionId" in put_links(client, article, [link])
    new_id, carried = stored_suggestions(store, article)
    assert new_id != old_id
    assert carried["versionId"] == new_id
    assert [s["url"] for s in carried["suggestions"]] == ["https://x.vn/khac/"]
    assert carried["suggestions"][0]["versionId"] == new_id


def test_a_new_anchor_for_a_linked_page_needs_no_plan_and_a_wikipedia_link_is_dropped(client, llm, store, be):
    article = written(client, llm, store, be)
    target = {"targetId": "post:0", "title": "Hộp carton 5 lớp", "url": "https://x.vn/5-lop/", "kind": "post"}
    update_outline_targets(store, article, [[target], []])
    link = {"sectionIndex": 0, "anchor": "Hộp dày 3 lớp", "url": target["url"], "kind": "internal"}
    path = f"/writing/articles/{article}/draft/links"
    assert client.put(path, json={"links": [link]}, headers=HEADERS).status_code == 200
    wiki = {"sectionIndex": 0, "anchor": "đóng gói", "url": "https://vi.wikipedia.org/wiki/Gi%E1%BA%A5y", "kind": "external"}
    assert client.put(path, json={"links": [{**link, "anchor": "dày 3 lớp"}, wiki]}, headers=HEADERS).status_code == 200
    assert [saved["anchor"] for saved in read(client, article)["draft"]["links"]] == ["dày 3 lớp"]
