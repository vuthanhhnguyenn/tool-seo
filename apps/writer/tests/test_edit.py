import threading
import time
from hashlib import sha256

import pytest

from fastapi import Request
from fakes import HEADERS, events, outline, report
from test_draft import generate, ready

from writer.edit_service import EditService
from writer.llm import LlmError, LlmIncomplete
from writer.routes_draft import FindingRef, fix_draft
from writer.targeting import find_target_candidates


def written(client, llm, store, be, parts=None, final=None):
    article = ready(client, llm, store)
    llm.streams = parts or [["Hộp dày 3 lớp. Bạn dễ đóng gói."], ["Mục hai."], ["Mở bài."]]
    generate(client, article)
    if final:
        store.set_report(store.get_article(article)["draft_version_id"], final)
    llm.asked.clear()
    return article


def legacy_link_outline(store, article):
    current = store.get_article(article)
    version = store.get_version(current["outline_version_id"])
    content = version["content"]
    for section in content["outline"]["sections"]:
        section.pop("linkTargets", None)
    outline_version = store.add_version(
        article, "outline", content, version["report"], "user", "Legacy outline fixture", "test",
    )
    store.update_article(article, outline_version_id=outline_version)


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


def test_editing_a_cut_part_by_hand_completes_it(client, llm, store, be):
    from writer.llm import LlmIncomplete

    article = written(client, llm, store, be, parts=[["Một."], ["nửa", LlmIncomplete("x")], ["Mở."]])
    doc = read(client, article)["draft"]
    client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS)
    assert read(client, article)["draft"]["incomplete"] == [1]
    doc["draft"]["sections"][1]["text"] = "Người viết xong mục này."
    client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS)
    assert read(client, article)["draft"]["incomplete"] == []


def test_ai_edit_replaces_only_the_selection_and_saves_nothing(client, llm, store, be):
    article = written(client, llm, store, be)
    versions = len(store.list_versions(article))
    llm.streams = [["Bạn đóng gói nhanh, dày 3 lớp."]]
    body = {"sectionIndex": 0, "selection": "Bạn dễ đóng gói.", "action": "custom", "instruction": "nhấn tốc độ"}
    got = events(post(client, article, "draft/ai-edit", body))
    name, proposal = got[-1]
    assert name == "proposal" and proposal["text"] == "Hộp dày 3 lớp. Bạn đóng gói nhanh, dày 3 lớp."
    assert proposal["claims"] == []
    assert "nhấn tốc độ" in llm.asked[0][1] and len(store.list_versions(article)) == versions


def test_ai_edit_refuses_a_selection_that_is_not_in_the_part(client, llm, store, be):
    article = written(client, llm, store, be)
    body = {"sectionIndex": 1, "selection": "không có", "action": "shorter", "instruction": None}
    response = post(client, article, "draft/ai-edit", body)
    assert response.status_code == 409 and response.json()["code"] == "SELECTION_NOT_FOUND"
    body = {"sectionIndex": 0, "selection": None, "action": "custom", "instruction": None}
    assert post(client, article, "draft/ai-edit", body).status_code == 422


def ranged_edit(client, llm, store, be):
    article = written(client, llm, store, be)
    doc = read(client, article)["draft"]
    doc["draft"]["intro"] = "😀 áo áo !\r\n  "
    version = client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS).json()["versionId"]
    body = {
        "sectionIndex": -1, "selection": " áo ", "action": "natural", "instruction": None,
        "range": {"versionId": version, "start": 5, "end": 9,
                  "textHash": sha256("😀 áo áo !\n  ".encode()).hexdigest()},
    }
    return article, doc, body


def test_precise_edit_preserves_neighbors_of_second_match(client, llm, store, be):
    from writer.targeting import resolve_range

    assert resolve_range("😀 áo áo", 6, 8, "áo") == (5, 7)
    article, _, body = ranged_edit(client, llm, store, be)
    llm.streams = [[" mới", " "]]
    got = events(post(client, article, "draft/ai-edit", body))
    assert "".join(data["text"] for name, data in got if name == "delta") == " mới "
    assert got[-1] == ("proposal", {"sectionIndex": -1, "text": "😀 áo mới !\r\n  ", "claims": []})
    assert read(client, article)["draftVersionId"] == body["range"]["versionId"]


@pytest.mark.parametrize(("range_updates", "selection", "status"), [
    ({"textHash": "0" * 64}, " áo ", 409),
    ({"versionId": 999}, " áo ", 409),
    ({"start": 1}, " áo ", 409),
    ({"end": 99}, " áo ", 409),
    ({}, "áo", 409),
    ({"end": 5}, " áo ", 422),
    ({}, "", 422),
])
def test_invalid_range_stops_before_stream(client, llm, store, be, range_updates, selection, status):
    article, _, body = ranged_edit(client, llm, store, be)
    body["range"].update(range_updates)
    body["selection"] = selection
    assert post(client, article, "draft/ai-edit", body).status_code == status
    assert not llm.asked


def test_ai_edit_spans_normalized_line_break(client, llm, store, be):
    article, _, body = ranged_edit(client, llm, store, be)
    body["selection"] = "!\n "
    body["range"].update(start=9, end=12)
    llm.streams = [["?\n"]]
    got = events(post(client, article, "draft/ai-edit", body))
    assert got[-1][1]["text"] == "😀 áo áo ?\n "


def test_ai_edit_accepts_explicit_whole_section(client, llm, store, be):
    article, _, body = ranged_edit(client, llm, store, be)
    del body["range"]
    body["selection"] = None
    llm.streams = [["Mở bài mới."]]
    got = events(post(client, article, "draft/ai-edit", body))
    assert got[-1] == ("proposal", {"sectionIndex": -1, "text": "Mở bài mới.", "claims": []})


def test_legacy_edit_rejects_ambiguous_selection(client, llm, store, be):
    article, _, body = ranged_edit(client, llm, store, be)
    del body["range"]
    body["selection"] = "áo"
    assert post(client, article, "draft/ai-edit", body).status_code == 409
    assert not llm.asked


def test_ai_edit_drops_proposal_when_autosave_changes_version(client, llm, store, be, monkeypatch):
    article, doc, body = ranged_edit(client, llm, store, be)

    def stream(*args):
        yield " mới "
        doc["draft"]["intro"] += "Sửa tay"
        assert client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS).status_code == 200

    monkeypatch.setattr(llm, "stream_text", stream)
    got = events(post(client, article, "draft/ai-edit", body))
    assert [name for name, _ in got] == ["delta", "error"]
    assert got[-1][1]["code"] == "STALE_SELECTION"


def test_fix_proposes_per_section_and_saves_nothing(client, llm, store, be):
    article = written(client, llm, store, be)
    before = (len(store.list_versions(article)), read(client, article)["draftVersionId"])
    be.article_reports = [{"ruleSetVersion": "v1", "passed": False, "findings": [
        {"ruleId": "R-0", "level": "H", "message": "lỗi 0", "quote": "Hộp dày 3 lớp"},
        {"ruleId": "R-1", "level": "H", "message": "lỗi 1", "quote": "Mục hai"},
    ]}]
    llm.streams = [["Mục đã sửa ⟦SP-1⟧."], ["Mục đã sửa."]]
    got = events(post(client, article, "draft/fix", {"ruleId": None, "quote": None}))
    assert {n for n, _ in got} == {"status", "proposal"}
    by_index = {p["sectionIndex"]: p for p in (d for n, d in got if n == "proposal")}
    assert set(by_index) == {0, 1}
    assert all(p["text"] == "Mục đã sửa." for p in by_index.values())
    assert by_index[0]["claims"] == []
    assert by_index[0]["findings"] == [{"ruleId": "R-0", "message": "lỗi 0", "quote": "Hộp dày 3 lớp"}]
    assert by_index[1]["findings"] == [{"ruleId": "R-1", "message": "lỗi 1", "quote": "Mục hai"}]
    assert (len(store.list_versions(article)), read(client, article)["draftVersionId"]) == before


def test_a_cut_rewrite_gives_no_proposal(client, llm, store, be):
    article = written(client, llm, store, be)
    be.article_reports = [{"ruleSetVersion": "v1", "passed": False, "findings": [
        {"ruleId": "R-0", "level": "H", "message": "lỗi 0", "quote": "Hộp dày 3 lớp"},
        {"ruleId": "R-1", "level": "H", "message": "lỗi 1", "quote": "Mục hai"},
    ]}]
    llm.streams = [["Mục đã sửa ⟦SP-1⟧."], ["nửa", LlmIncomplete("cắt")]]
    got = events(post(client, article, "draft/fix", {"ruleId": None, "quote": None}))
    proposals = [d for n, d in got if n == "proposal"]
    assert [p["text"] for p in proposals] == ["Mục đã sửa."]
    statuses = [d["message"] for n, d in got if n == "status"]
    assert statuses[0] == "Đang chấm rule" and "ngắt" in statuses[1] and len(statuses) == 2


def test_skipped_findings_get_no_proposal(client, llm, store, be):
    article = written(client, llm, store, be, final=report("H", quote="Hộp dày 3 lớp"))
    ok = post(client, article, "skips", {"ruleId": "R-0", "quote": "Hộp dày 3 lớp", "reason": "đã kiểm"})
    assert ok.status_code == 200
    be.article_reports = [report("H", quote="Hộp dày 3 lớp")]
    llm.streams = [["x"]]
    got = events(post(client, article, "draft/fix", {"ruleId": None, "quote": None}))
    assert [n for n, _ in got if n == "proposal"] == []
    assert ("status", {"message": "Không có đoạn nào cần sửa"}) in got
    assert llm.asked == []


def test_saving_works_while_proposals_stream(client, llm, store, be):
    article = written(client, llm, store, be)
    be.article_reports = [{"ruleSetVersion": "v1", "passed": False, "findings": [
        {"ruleId": "R-0", "level": "H", "message": "lỗi", "quote": "Mục hai"}]}]
    request = Request({"type": "http", "app": client.app})
    fix_draft(request, article, FindingRef(), "u@x")  # the stream opens without taking the article lock
    assert store.try_lock(article)  # so autosave can take it while proposals stream
    store.unlock(article)
    first = next(EditService(store, be, llm).fix(article, None, None, "u@x"))
    assert first.startswith("event: status")  # first event read, nothing saved yet
    doc = read(client, article)["draft"]
    saved = client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS)
    assert saved.status_code == 200


def test_hard_findings_can_be_passed_with_a_reason(client, llm, store, be):
    article = written(client, llm, store, be, final=report("H", quote="Mục hai"))
    unknown = post(client, article, "skips", {"ruleId": "R-9", "quote": None, "reason": "đã kiểm"})
    assert (unknown.status_code, unknown.json()["code"]) == (409, "CANNOT_SKIP")
    short = post(client, article, "skips", {"ruleId": "R-0", "quote": "Mục hai", "reason": "ok"})
    assert short.status_code == 422
    ok = post(client, article, "skips", {"ruleId": "R-0", "quote": "Mục hai", "reason": "đã kiểm"}).json()
    assert ok["skips"][0]["ruleId"] == "R-0"
    gone = client.delete(f"/writing/articles/{article}/skips", params={"ruleId": "R-0", "quote": "Mục hai"}, headers=HEADERS).json()
    assert gone["skips"] == []


def test_an_outline_finding_can_be_passed_before_any_draft(client, llm, store, be):
    a = client.post("/writing/articles", json={"focusKeyword": "thùng carton", "groupId": 36}, headers=HEADERS).json()["id"]
    llm.answers = [outline(), LlmError("không sửa được")]
    be.outline_reports = [report("H")]
    client.post(f"/writing/articles/{a}/outline/generate", headers=HEADERS)
    assert post(client, a, "outline/approve").json()["code"] == "OUTLINE_BLOCKED"
    assert post(client, a, "skips", {"ruleId": "R-0", "quote": None, "reason": "đã kiểm"}).status_code == 200
    assert post(client, a, "outline/approve").json()["status"] == "writing"


def test_fix_all_touches_only_sections_with_h_findings(client, llm, store, be):
    article = written(client, llm, store, be)
    be.article_reports = [{"ruleSetVersion": "v1", "passed": False, "findings": [
        {"ruleId": "WR-60", "level": "H", "message": "giá", "quote": "Mục hai"},
        {"ruleId": "WR-23", "level": "W", "message": "dài", "quote": "Hộp dày 3 lớp"},
    ]}]
    llm.streams = [["Mục hai đã sửa."]]
    got = events(post(client, article, "draft/fix", {"ruleId": None, "quote": None}))
    assert [p["sectionIndex"] for n, p in got if n == "proposal"] == [1]


def test_fix_all_leaves_wr24_to_the_user(client, llm, store, be):
    article = written(client, llm, store, be)
    be.article_reports = [{"ruleSetVersion": "v1", "passed": False, "findings": [
        {"ruleId": "WR-24", "level": "H", "message": "còn chỗ thiếu", "quote": "Mục hai"},
    ]}]
    got = events(post(client, article, "draft/fix", {"ruleId": None, "quote": None}))
    assert ("status", {"message": "Không có đoạn nào cần sửa"}) in got and llm.asked == []


def test_fix_all_places_wr17_in_intro_or_last_section(client, llm, store, be):
    article = written(client, llm, store, be)
    be.article_reports = [{"ruleSetVersion": "v1", "passed": False, "findings": [
        {"ruleId": "WR-17", "level": "H", "message": "Từ khóa chính không có trong 100 từ đầu"},
        {"ruleId": "WR-17", "level": "H", "message": "Từ khóa chính không có trong đoạn cuối"},
    ]}]
    llm.streams = [["Sửa một."], ["Sửa hai."]]
    got = events(post(client, article, "draft/fix", {"ruleId": None, "quote": None}))
    assert sorted(p["sectionIndex"] for n, p in got if n == "proposal") == [-1, 1]


def edit_of(quote, replacement, index=0, kind="dai_dong"):
    return {"sectionIndex": index, "quote": quote, "replacement": replacement, "reason": "vì thế", "kind": kind}


def review(client, article):
    return events(post(client, article, "draft/review"))


def test_review_groups_edits_into_proposals(client, llm, store, be):
    article = written(client, llm, store, be)
    llm.answers = [{"edits": [
        edit_of("Hộp dày 3 lớp.", "Hộp 3 lớp."),
        edit_of("Bạn dễ đóng gói.", "Bạn đóng gói dễ.", kind="lap_y"),
        edit_of("Mục hai.", "Mục cuối.", index=1),
    ]}]
    got = review(client, article)
    proposals = {p["sectionIndex"]: p for n, p in got if n == "proposal"}
    assert proposals[0]["text"] == "Hộp 3 lớp. Bạn đóng gói dễ."
    assert [f["ruleId"] for f in proposals[0]["findings"]] == ["Dài dòng", "Lặp ý"]
    assert proposals[1]["text"] == "Mục cuối."
    assert llm.asked[-1][0] == "review"


def test_review_drops_edit_with_unknown_quote(client, llm, store, be):
    article = written(client, llm, store, be)
    llm.answers = [{"edits": [edit_of("không có câu này", "x"), edit_of("Mục hai.", "y", index=9)]}]
    got = review(client, article)
    assert [n for n, _ in got] == ["status", "status"]
    assert got[-1][1]["message"] == "AI không thấy chỗ nào cần sửa"


def test_review_inserts_missing_idea_after_quote(client, llm, store, be):
    article = written(client, llm, store, be)
    llm.answers = [{"edits": [edit_of("Hộp dày 3 lớp.", "Sóng B chịu lực.", kind="thieu_y")]}]
    [proposal] = [p for n, p in review(client, article) if n == "proposal"]
    assert proposal["text"] == "Hộp dày 3 lớp. Sóng B chịu lực. Bạn dễ đóng gói."


def test_review_saves_nothing_and_takes_no_lock(client, llm, store, be):
    article = written(client, llm, store, be)
    before = len(store.list_versions(article))
    llm.answers = [{"edits": [edit_of("Mục hai.", "Khác.", index=1)]}]
    stream = EditService(store, be, llm).review(article)
    assert next(stream).startswith("event: status")
    assert store.try_lock(article)
    store.unlock(article)
    assert any(m.startswith("event: proposal") for m in stream)
    assert len(store.list_versions(article)) == before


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


def test_paragraph_fixes_replace_the_whole_paragraph_but_preserve_its_neighbors(client, llm, store, be):
    text = "Đoạn một 😀.\n\nCâu đầu. Câu dài còn tiếp. Câu cuối.\n\nĐoạn ba."
    article = written(client, llm, store, be, parts=[[text], ["Mục hai."], ["Mở bài."]])
    detail = read(client, article)
    for rule, quote in [("WR-23", "Câu dài"), ("WR-68", "Câu đầu")]:
        target, = find_target_candidates(detail["draft"], quote)
        result = report("W", quote=quote)
        result["findings"][0].update(ruleId=rule)
        location = {"target": target} if rule == "WR-23" else {}
        result["findings"][0].update(location)
        be.article_reports = [result]
        llm.streams = [["Đã rút gọn."]]
        response = post(client, article, "draft/fix", {
            "ruleId": rule, "quote": quote, **location, "expectedVersionId": detail["draftVersionId"],
        })
        assert response.status_code == 200, response.text
        assert [p["text"] for n, p in events(response) if n == "proposal"] == ["Đoạn một 😀.\n\nĐã rút gọn.\n\nĐoạn ba."]
    assert read(client, article)["draft"] == detail["draft"]


def test_named_fix_requires_a_current_finding(client, llm, store, be):
    article = written(client, llm, store, be, final=report("B", quote="Mục hai"))
    before = (len(store.list_versions(article)), read(client, article)["draftVersionId"])
    be.article_reports = [report()]
    stale = post(client, article, "draft/fix", {"ruleId": "R-0", "quote": "Mục hai"})
    assert (stale.status_code, stale.json()["code"]) == (409, "STALE_FINDING")
    assert not llm.asked
    be.article_reports = [report("B", quote="Mục hai")]
    llm.streams = [["Mục hai đã sửa ⟦SP-1⟧."]]
    got = events(post(client, article, "draft/fix", {"ruleId": "R-0", "quote": "Mục hai"}))
    proposals = [d for n, d in got if n == "proposal"]
    assert [(p["sectionIndex"], p["text"]) for p in proposals] == [(1, "Mục hai đã sửa.")]
    assert proposals[0]["findings"] == [{"ruleId": "R-0", "message": "lỗi 0", "quote": "Mục hai"}]
    assert (len(store.list_versions(article)), read(client, article)["draftVersionId"]) == before


def with_missing(client, llm, store, be):
    article = written(client, llm, store, be)
    doc = read(client, article)["draft"]
    doc["draft"]["sections"][0]["text"] = "Hộp dày 3 lớp. Giá [CẦN BỔ SUNG: giá] mỗi thùng."
    doc["draft"]["sections"][1]["text"] = "Mục hai."
    client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS)
    llm.asked.clear()
    return article


def test_drop_missing_proposes_only_parts_with_a_placeholder(client, llm, store, be):
    article = with_missing(client, llm, store, be)
    versions = len(store.list_versions(article))
    llm.streams = [["Hộp dày 3 lớp."]]
    got = events(post(client, article, "draft/drop-missing", {"quote": None}))
    proposals = [p for n, p in got if n == "proposal"]
    assert [(p["sectionIndex"], p["text"]) for p in proposals] == [(0, "Hộp dày 3 lớp.")]
    assert proposals[0]["findings"][0]["quote"] == "[CẦN BỔ SUNG: giá]"
    assert "[CẦN BỔ SUNG: giá]" in llm.asked[0][1] and len(store.list_versions(article)) == versions


def test_drop_missing_refuses_a_rewrite_that_keeps_a_placeholder_or_adds_a_number(client, llm, store, be):
    article = with_missing(client, llm, store, be)
    for answer in ["Hộp dày 3 lớp. Giá [CẦN BỔ SUNG: giá].", "Hộp dày 3 lớp, giá 12.000đ."]:
        llm.streams = [[answer]]
        got = events(post(client, article, "draft/drop-missing", {"quote": None}))
        assert not [p for n, p in got if n == "proposal"]
        assert any(n == "status" and "không bỏ được" in p["message"] for n, p in got)


def test_drop_missing_with_a_quote_touches_only_that_part(client, llm, store, be):
    article = with_missing(client, llm, store, be)
    got = events(post(client, article, "draft/drop-missing", {"quote": "[CẦN BỔ SUNG: phí ship]"}))
    assert ("status", {"message": "Không còn chỗ [CẦN BỔ SUNG] nào"}) in got and llm.asked == []


LINK = {"sectionIndex": 0, "anchor": "Hộp dày 3 lớp", "url": "https://x.vn/hop/", "kind": "internal"}
DEAD = {"sectionIndex": 0, "anchor": "không có trong mục", "url": "https://x.vn/khac/", "kind": "internal"}


def put_links(client, article, links):
    return client.put(f"/writing/articles/{article}/draft/links", json={"links": links}, headers=HEADERS).json()


def test_choosing_links_saves_a_version_and_drops_dead_anchors(client, llm, store, be):
    article = written(client, llm, store, be)
    legacy_link_outline(store, article)
    versions = len(store.list_versions(article))
    saved = put_links(client, article, [LINK, DEAD])
    after = read(client, article)
    assert after["draft"]["links"] == [LINK] and saved["versionId"] == after["draftVersionId"]
    assert len(store.list_versions(article)) == versions + 1
    assert be.article_calls[-1]["links"] == [LINK]


def test_saving_text_keeps_the_links_and_ignores_links_from_the_client(client, llm, store, be):
    article = written(client, llm, store, be)
    legacy_link_outline(store, article)
    put_links(client, article, [LINK])
    doc = read(client, article)["draft"]
    doc["links"] = [DEAD]
    doc["draft"]["sections"][1]["text"] = "Mục hai đã sửa."
    client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS)
    assert read(client, article)["draft"]["links"] == [LINK]


def test_a_draft_saved_without_links_still_saves(client, llm, store, be):
    article = written(client, llm, store, be)
    doc = read(client, article)["draft"]
    doc.pop("links")
    assert client.put(f"/writing/articles/{article}/draft", json=doc, headers=HEADERS).status_code == 200
    assert read(client, article)["draft"]["links"] == []


def test_rewriting_one_section_keeps_the_links(client, llm, store, be):
    article = written(client, llm, store, be)
    legacy_link_outline(store, article)
    put_links(client, article, [LINK])
    llm.streams = [["Mục hai viết lại."]]
    events(post(client, article, "draft/sections/1/regenerate"))
    assert read(client, article)["draft"]["links"] == [LINK]
    assert be.article_calls[-1]["links"] == [LINK]


def test_changing_links_needs_a_new_approval(client, llm, store, be):
    article = written(client, llm, store, be)
    legacy_link_outline(store, article)
    store.update_article(article, approved_version_id=1, status="approved")
    put_links(client, article, [LINK])
    after = read(client, article)
    assert (after["approvedVersionId"], after["status"]) == (None, "draft")

def test_fill_uses_only_the_selected_sentence_and_supplied_fact(client, llm, store, be):
    selected = "Giá in là [CẦN BỔ SUNG: giá in túi]."
    article = written(client, llm, store, be, parts=[[selected + " Đặt trước."], ["Hai."], ["Mở."]])
    body = {"sectionIndex": 0, "selection": selected, "action": "fill", "instruction": "15.000đ/cái từ 500 cái"}
    llm.streams = [["Giá in là 15.000đ/cái từ 500 cái."]]
    got = events(post(client, article, "draft/ai-edit", body))
    assert got[-1][0] == "proposal" and got[-1][1]["text"] == "Giá in là 15.000đ/cái từ 500 cái. Đặt trước."
    assert "<thong_tin_dan>" in llm.asked[-1][1] and "15.000đ/cái từ 500 cái" in llm.asked[-1][1]
    assert post(client, article, "draft/ai-edit", body | {"instruction": ""}).status_code == 422
    llm.streams = [["Giá in là 9.000đ/cái và miễn phí giao hàng."]]
    assert events(post(client, article, "draft/ai-edit", body))[-1][0] == "error"
