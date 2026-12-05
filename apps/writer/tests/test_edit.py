from fakes import HEADERS, events, report
from test_draft import generate, ready


def written(client, llm, store, be, parts=None, final=None):
    article = ready(client, llm, store)
    llm.streams = parts or [["Mở bài."], ["Hộp dày 3 lớp ⟦SP-1⟧. Bạn dễ đóng gói."], ["Mục hai."]]
    generate(client, article)
    if final:
        store.set_report(store.get_article(article)["draft_version_id"], final)
    llm.asked.clear()
    return article


def read(client, article):
    return client.get(f"/writing/articles/{article}", headers=HEADERS).json()


def post(client, article, path, body=None):
    return client.post(f"/writing/articles/{article}/{path}", json=body or {}, headers=HEADERS)


def test_saving_drops_claims_of_removed_sentences_and_clears_approval(client, llm, store, be):
    article = written(client, llm, store, be)
    store.update_article(article, approved_version_id=1, status="approved")
    doc = read(client, article)["draft"]
    doc["draft"]["sections"][0]["text"] = "Bạn dễ đóng gói."
    saved = client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS).json()
    after = read(client, article)
    assert after["draft"]["draft"]["claims"] == [] and saved["versionId"] == after["draftVersionId"]
    assert (after["approvedVersionId"], after["status"]) == (None, "draft")
    assert be.article_calls[-1]["useJudge"] is False


def test_a_claim_for_a_source_the_section_does_not_use_is_dropped(client, llm, store, be):
    article = written(client, llm, store, be)
    doc = read(client, article)["draft"]
    doc["draft"]["claims"].append({"sentence": "Mục hai.", "sourceId": "SP-9"})
    client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS)
    assert [c["sourceId"] for c in read(client, article)["draft"]["draft"]["claims"]] == ["SP-1"]


def test_editing_a_cut_part_by_hand_completes_it(client, llm, store, be):
    from writer.llm import LlmIncomplete

    article = written(client, llm, store, be, parts=[["Mở."], ["Một."], ["nửa", LlmIncomplete("x")]])
    doc = read(client, article)["draft"]
    client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS)
    assert read(client, article)["draft"]["incomplete"] == [1]
    doc["draft"]["sections"][1]["text"] = "Người viết xong mục này."
    client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS)
    assert read(client, article)["draft"]["incomplete"] == []


def test_ai_edit_replaces_only_the_selection_and_saves_nothing(client, llm, store, be):
    article = written(client, llm, store, be)
    versions = len(store.list_versions(article))
    llm.streams = [["Bạn đóng gói nhanh, dày 3 lớp ⟦SP-1⟧."]]
    body = {"sectionIndex": 0, "selection": "Bạn dễ đóng gói.", "action": "custom", "instruction": "nhấn tốc độ"}
    got = events(post(client, article, "draft/ai-edit", body))
    assert "⟦" not in "".join(d["text"] for n, d in got if n == "delta")
    name, proposal = got[-1]
    assert name == "proposal" and proposal["text"] == "Hộp dày 3 lớp. Bạn đóng gói nhanh, dày 3 lớp."
    assert [c["sentence"] for c in proposal["claims"]] == ["Hộp dày 3 lớp.", "Bạn đóng gói nhanh, dày 3 lớp."]
    assert "nhấn tốc độ" in llm.asked[0][1] and len(store.list_versions(article)) == versions


def test_ai_edit_refuses_a_selection_that_is_not_in_the_part(client, llm, store, be):
    article = written(client, llm, store, be)
    body = {"sectionIndex": 1, "selection": "không có", "action": "shorter", "instruction": None}
    assert post(client, article, "draft/ai-edit", body).json()["code"] == "SELECTION_NOT_FOUND"
    body = {"sectionIndex": 0, "selection": None, "action": "custom", "instruction": None}
    assert post(client, article, "draft/ai-edit", body).status_code == 422


def test_fixing_one_finding_rewrites_only_its_part(client, llm, store, be):
    article = written(client, llm, store, be)
    be.article_reports = [report("B", quote="Mục hai"), report()]
    llm.streams = [["Mục hai đã sửa."]]
    got = events(post(client, article, "draft/fix", {"ruleId": "R-0", "quote": "Mục hai"}))
    detail = got[-1][1]["detail"]
    assert [s["text"] for s in detail["draft"]["draft"]["sections"]][1] == "Mục hai đã sửa."
    assert detail["draftReport"]["passed"] and len(llm.asked) == 1


def test_skipped_findings_are_left_alone_and_hard_ones_cannot_be_skipped(client, llm, store, be):
    article = written(client, llm, store, be, final=report("B", "H", quote="Mục hai"))
    llm.streams = [["x"]]
    hard = post(client, article, "skips", {"ruleId": "R-1", "quote": "Mục hai", "reason": "đã kiểm"})
    assert (hard.status_code, hard.json()["code"]) == (400, "CANNOT_SKIP")
    unknown = post(client, article, "skips", {"ruleId": "R-9", "quote": None, "reason": "đã kiểm"})
    assert unknown.status_code == 400
    ok = post(client, article, "skips", {"ruleId": "R-0", "quote": "Mục hai", "reason": "đã kiểm"}).json()
    assert ok["skips"][0]["ruleId"] == "R-0"
    llm.streams = []
    be.article_reports = [report("B", quote="Mục hai")]
    events(post(client, article, "draft/fix", {"ruleId": None, "quote": None}))
    assert llm.asked == []
    gone = client.delete(f"/writing/articles/{article}/skips", params={"ruleId": "R-0", "quote": "Mục hai"}, headers=HEADERS).json()
    assert gone["skips"] == []


def test_judge_check_is_saved_on_the_current_version(client, llm, store, be):
    article = written(client, llm, store, be)
    be.article_reports = [report("W")]
    r = post(client, article, "draft/check", {"useJudge": True}).json()
    assert read(client, article)["draftReport"] == r


def test_restoring_a_version_makes_a_new_one_and_clears_approval(client, llm, store, be):
    article = written(client, llm, store, be)
    first = read(client, article)["draftVersionId"]
    doc = read(client, article)["draft"]
    doc["draft"]["intro"] = "Đổi."
    client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS)
    store.update_article(article, approved_version_id=first, status="approved")
    listed = client.get(f"/writing/articles/{article}/versions", headers=HEADERS).json()
    assert listed[0]["kind"] == "draft" and listed[0]["author"] == "user" and listed[0]["createdBy"] == "u@x"
    old = client.get(f"/writing/articles/{article}/versions/{first}", headers=HEADERS).json()
    assert old["content"]["draft"]["intro"] == "Mở bài."
    restored = post(client, article, f"versions/{first}/restore").json()
    assert restored["draft"]["draft"]["intro"] == "Mở bài." and restored["approvedVersionId"] is None
    assert restored["draftVersionId"] != first
    assert client.get(f"/writing/articles/999/versions/{first}", headers=HEADERS).status_code == 404


def retitle(client, article):
    doc = read(client, article)["draft"]
    doc["draft"] |= {"title": "Tiêu đề tôi đặt", "meta": "Meta tôi đặt", "slug": "cua-toi"}
    client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS)


def head(client, article):
    d = read(client, article)["draft"]["draft"]
    return d["title"], d["meta"], d["slug"]


def test_rewriting_a_section_keeps_the_title_and_meta_the_user_set(client, llm, store, be):
    article = written(client, llm, store, be)
    retitle(client, article)
    llm.streams = [["Mục mới."]]
    events(post(client, article, "draft/sections/1/regenerate"))
    assert read(client, article)["draft"]["draft"]["sections"][1]["text"] == "Mục mới."
    assert head(client, article) == ("Tiêu đề tôi đặt", "Meta tôi đặt", "cua-toi")


def test_fixing_a_finding_keeps_and_checks_the_title_the_user_set(client, llm, store, be):
    article = written(client, llm, store, be)
    retitle(client, article)
    be.article_reports = [report("B", quote="Mục hai."), report()]
    llm.streams = [["Mục đã sửa."]]
    events(post(client, article, "draft/fix"))
    assert be.article_calls[-1]["draft"]["title"] == "Tiêu đề tôi đặt"
    assert head(client, article) == ("Tiêu đề tôi đặt", "Meta tôi đặt", "cua-toi")


def test_the_article_sources_can_be_read(client, llm, store, be):
    article = written(client, llm, store, be)
    got = client.get(f"/writing/articles/{article}/sources", headers=HEADERS).json()
    assert got[0]["id"] == "SP-1" and "Hộp carton" in got[0]["text"]
