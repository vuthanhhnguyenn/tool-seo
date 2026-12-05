import json

from fakes import HEADERS, events, outline, report

from writer.draft_service import DraftService
from writer.llm import LlmError, LlmIncomplete
from writer.parts import DisplayFilter


def ready(client, llm, store):
    body = {"focusKeyword": "thùng carton", "groupId": 36}
    a = client.post("/writing/articles", json=body, headers=HEADERS).json()
    llm.answers = [outline("Một", "Hai")]
    client.post(f"/writing/articles/{a['id']}/outline/generate", headers=HEADERS)
    approved = client.post(f"/writing/articles/{a['id']}/outline/approve", headers=HEADERS).json()
    assert approved["status"] == "writing"
    llm.asked.clear()
    return a["id"]


PARTS = [["Mở bài ", "về thùng ⟦SP", "-1⟧. Hết."], ["Mục một dày ⟦SP-1⟧", "."], ["Mục hai ⟦SP-9⟧."]]


def generate(client, article_id):
    return events(client.post(f"/writing/articles/{article_id}/draft/generate", headers=HEADERS))


def test_parts_stream_in_order_without_markers_and_claims_are_saved(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [list(p) for p in PARTS]
    got = generate(client, article)
    order = [(n, d.get("index")) for n, d in got if n in ("section_start", "section_end")]
    assert order == [("section_start", -1), ("section_end", -1), ("section_start", 0), ("section_end", 0), ("section_start", 1), ("section_end", 1)]
    deltas = "".join(d["text"] for n, d in got if n == "delta")
    assert "⟦" not in deltas and "SP-" not in deltas
    assert [n for n, _ in got][-2:] == ["report", "done"]
    draft = got[-1][1]["detail"]["draft"]
    assert draft["draft"]["intro"] == "Mở bài về thùng. Hết."
    assert [s["text"] for s in draft["draft"]["sections"]] == ["Mục một dày.", "Mục hai."]
    assert draft["draft"]["claims"] == [
        {"sentence": "Mở bài về thùng.", "sourceId": "SP-1"}, {"sentence": "Mục một dày.", "sourceId": "SP-1"},
    ]
    assert (draft["incomplete"], got[-1][1]["detail"]["status"]) == ([], "draft")
    assert be.article_calls[0]["useJudge"] is True
    cached = {json.dumps(c, ensure_ascii=False) for _, _, c in llm.asked}
    assert len(cached) == 1  # the cached block is the same for every part


def test_a_cut_part_is_marked_incomplete_and_not_rewritten(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Mở."], ["Mục một."], ["nửa chừng", LlmIncomplete("cắt")]]
    be.article_reports = [report("B", quote="nửa chừng")]
    got = generate(client, article)
    assert ("section_end", {"index": 1, "complete": False}) in got
    assert got[-1][1]["detail"]["draft"]["incomplete"] == [1]
    assert llm.streams == [] and len(llm.asked) == 3


def test_only_the_part_holding_the_quote_is_rewritten(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Mở."], ["Câu sai ở đây."], ["Mục hai."], ["Câu đúng ⟦SP-1⟧."]]
    be.article_reports = [report("B", quote="câu  SAI ở"), report()]
    detail = generate(client, article)[-1][1]["detail"]
    assert [s["text"] for s in detail["draft"]["draft"]["sections"]] == ["Câu đúng.", "Mục hai."]
    assert detail["draft"]["draft"]["claims"] == [{"sentence": "Câu đúng.", "sourceId": "SP-1"}]
    assert detail["draftReport"]["passed"]


def test_a_worse_rewrite_is_dropped_and_unmatched_findings_are_left(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Mở."], ["Câu sai."], ["Mục hai."], ["Còn tệ hơn."]]
    be.article_reports = [report("B", quote="Câu sai"), report("B", "H", quote="tệ")]
    detail = generate(client, article)[-1][1]["detail"]
    assert detail["draft"]["draft"]["sections"][0]["text"] == "Câu sai."
    assert len(llm.asked) == 4
    llm.streams = [["Mở."], ["Một."], ["Hai."]]
    be.article_reports = [report("B", quote="không có trong bài")]
    llm.asked.clear()
    generate(client, article)
    assert len(llm.asked) == 3


def test_service_down_stops_at_the_first_part(client, llm, store):
    article = ready(client, llm, store)
    llm.streams = [[LlmError("không gọi được")]]
    assert generate(client, article)[-1] == ("error", {"message": "không gọi được"})
    assert store.get_article(article)["draft_version_id"] is None


def test_leaving_midway_keeps_what_was_written(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Mở."], ["Một."], ["Hai."]]
    stream = DraftService(store, be, llm).generate(article, "u")
    for message in stream:
        if message.startswith("event: section_end"):
            break
    stream.close()
    saved = store.get_version(store.get_article(article)["draft_version_id"])["content"]
    assert saved["draft"]["intro"] == "Mở." and saved["incomplete"] == [0, 1]


def test_approving_needs_an_outline_without_hard_findings(client, llm, store, be):
    a = client.post("/writing/articles", json={"focusKeyword": "x", "groupId": 36}, headers=HEADERS).json()
    early = client.post(f"/writing/articles/{a['id']}/outline/approve", headers=HEADERS)
    assert early.json()["code"] == "NO_OUTLINE"
    llm.answers = [outline(), outline(), outline()]
    be.outline_reports = [report("H"), report("H"), report("H")]
    client.post(f"/writing/articles/{a['id']}/outline/generate", headers=HEADERS)
    blocked = client.post(f"/writing/articles/{a['id']}/outline/approve", headers=HEADERS)
    assert (blocked.status_code, blocked.json()["code"]) == (409, "OUTLINE_BLOCKED")
    refused = client.post(f"/writing/articles/{a['id']}/draft/generate", headers=HEADERS)
    assert refused.json()["code"] == "OUTLINE_NOT_APPROVED"


def test_faq_answers_follow_the_outline_questions(client, llm, store):
    a = client.post("/writing/articles", json={"focusKeyword": "x", "groupId": 36, "questions": ["Giá?"]}, headers=HEADERS).json()
    llm.answers = [outline() | {"faq": ["Giá?"]}]
    client.post(f"/writing/articles/{a['id']}/outline/generate", headers=HEADERS)
    client.post(f"/writing/articles/{a['id']}/outline/approve", headers=HEADERS)
    llm.streams = [["Mở."], ["Một."], ["Hai."]]
    llm.answers = [{"answers": ["Liên hệ ⟦SP-1⟧.", "thừa"]}]
    draft = generate(client, a["id"])[-1][1]["detail"]["draft"]
    assert draft["faq"] == [{"question": "Giá?", "answer": "Liên hệ."}]


def test_one_part_can_be_written_again(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Mở."], ["nửa", LlmIncomplete("cắt")], ["Hai ⟦SP-1⟧."]]
    generate(client, article)
    llm.streams = [["Một viết lại."]]
    got = events(client.post(f"/writing/articles/{article}/draft/sections/0/regenerate", headers=HEADERS))
    detail = got[-1][1]["detail"]
    assert detail["draft"]["draft"]["sections"][0]["text"] == "Một viết lại."
    assert detail["draft"]["incomplete"] == []
    assert [c["sentence"] for c in detail["draft"]["draft"]["claims"]] == ["Hai."]
    assert be.article_calls[-1]["useJudge"] is False


def test_display_filter_never_leaks_a_split_marker():
    f = DisplayFilter()
    out = [f.feed(c) for c in ["Dày ", "⟦", "SP-", "1⟧", " lắm ⟦SP-2⟧", ".", " Cuối ⟦dở"]] + [f.flush()]
    assert "".join(out) == "Dày lắm. Cuối"
    assert all("⟦" not in x and "⟧" not in x for x in out)


def test_the_part_being_written_is_named_while_it_streams(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [list(p) for p in PARTS]
    got = generate(client, article)
    messages = [d["message"] for n, d in got if n == "status"]
    assert messages[:3] == ["AI đang viết 1/3: Mở bài", "AI đang viết 2/3: Một", "AI đang viết 3/3: Hai"]
    llm.streams = [["Mục một mới."]]
    again = events(client.post(f"/writing/articles/{article}/draft/sections/0/regenerate", headers=HEADERS))
    assert ("status", {"message": "AI đang viết lại: Một"}) in again


def test_a_heading_written_inside_a_part_never_reaches_the_article(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [
        ["Mở."],
        ["Đoạn dẫn.\n\n### Hai\n\nViết lấn sang mục sau."],
        ["Ý đầu.\n\n#### Ý nhỏ\n\nÝ sau."],
    ]
    draft = generate(client, article)[-1][1]["detail"]["draft"]["draft"]
    assert [s["text"] for s in draft["sections"]] == ["Đoạn dẫn.", "Ý đầu.\n\nÝ sau."]


def test_every_ai_judged_check_asks_the_judge_even_with_code_findings(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [list(p) for p in PARTS]
    generate(client, article)
    client.post(f"/writing/articles/{article}/draft/check", json={"useJudge": True}, headers=HEADERS)
    events(client.post(f"/writing/articles/{article}/draft/fix", json={"ruleId": None, "quote": None}, headers=HEADERS))
    judged = [c for c in be.article_calls if c["useJudge"]]
    assert len(judged) >= 3
    # Otherwise code findings keep the judge away, and a judge finding can never be fixed or compared.
    assert all(c["forceJudge"] for c in judged)
