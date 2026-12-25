import json
import threading
import time

import pytest
from fakes import HEADERS, FakeLlm, events, outline, report, section

from writer import draft_service
from writer.draft_service import DraftService
from writer.llm import LlmError, LlmIncomplete
from writer.parts import spelled_figures


@pytest.fixture(autouse=True)
def no_wait(monkeypatch):
    monkeypatch.setattr(draft_service, "RETRY_WAIT", 0)


def ready(client, llm, store, *headings):
    body = {"focusKeyword": "thùng carton", "groupId": 36, "style": {"allowH3": False}}
    a = client.post("/writing/articles", json=body, headers=HEADERS).json()
    llm.answers = [outline(*(headings or ("Một", "Hai")))]
    client.post(f"/writing/articles/{a['id']}/outline/generate", headers=HEADERS)
    approved = client.post(f"/writing/articles/{a['id']}/outline/approve", headers=HEADERS).json()
    assert approved["status"] == "writing"
    llm.asked.clear()
    return a["id"]


PARTS = [["Mở bài ", "về thùng ⟦SP", "-1⟧. Hết."], ["Mục một dày ⟦SP-1⟧", "."], ["Mục hai ⟦SP-9⟧."]]


def generate(client, article_id):
    return events(client.post(f"/writing/articles/{article_id}/draft/generate", headers=HEADERS))


def test_parts_stream_in_order_without_markers(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [PARTS[1], PARTS[2], PARTS[0]]  # các mục trước, mở bài ở làn cuối
    got = generate(client, article)
    order = [(n, d.get("index")) for n, d in got if n in ("section_start", "section_end")]
    assert order == [("section_start", 0), ("section_end", 0), ("section_start", 1), ("section_end", 1), ("section_start", -1), ("section_end", -1)]
    deltas = "".join(d["text"] for n, d in got if n == "delta")
    assert "⟦" not in deltas and "⟧" not in deltas
    assert [n for n, _ in got][-2:] == ["report", "done"]
    draft = got[-1][1]["detail"]["draft"]
    assert draft["draft"]["intro"] == "Mở bài về thùng. Hết."
    assert [s["text"] for s in draft["draft"]["sections"]] == ["Mục một dày.", "Mục hai."]
    assert draft["draft"]["claims"] == []
    assert (draft["incomplete"], got[-1][1]["detail"]["status"]) == ([], "draft")
    assert len(be.article_calls) == 1 and be.article_calls[0]["useJudge"] is False
    assert [t for t, *_ in llm.asked] == ["section", "section", "intro"]
    cached = {json.dumps(c, ensure_ascii=False) for _, _, c in llm.asked}
    assert len(cached) == 1  # the cached block is the same for every part


def test_site_product_prices_reach_the_article_check(client, llm, store, be):
    be.products_data = [{"id": 9, "name": "Thùng carton 3 lớp", "url": "https://hupuna.com/thung-3-lop/",
                         "price": "12000", "syncedAt": "2026-12-14T08:00:00.000Z", "attributes": [], "description": ""}]
    article = ready(client, llm, store)
    llm.streams = [list(p) for p in PARTS]
    generate(client, article)
    facts = be.article_calls[-1]["facts"]
    assert "Giá: 12.000đ" in facts and "Thùng carton 3 lớp" in facts


def test_check_body_has_facts_and_terms(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [list(p) for p in PARTS]
    generate(client, article)
    body = be.article_calls[-1]
    assert "sources" not in body
    assert "Hupuna" in body["facts"] and "Hộp carton" in body["catalogText"]
    assert body["terms"] == [[], []] and body["longTail"] == []


def test_packet_lists_other_sections_scope(client, llm, store):
    article = ready(client, llm, store)
    llm.streams = [list(p) for p in PARTS]
    generate(client, article)
    first = llm.asked[0][1]
    assert "Viết mục: Một" in first
    assert first.split("Các mục khác đã lo")[1].count("- Hai") == 1 and "- Một" not in first
    assert "- Hai:" in "".join(llm.asked[0][2])  # what the other section covers is read in the shared plan


class ByHeading(FakeLlm):
    """Trả lời theo nội dung câu hỏi, để chạy song song vẫn biết phần nào nhận chữ nào."""

    def __init__(self, replies):
        super().__init__()
        self.replies, self.calls = replies, []
        self.guard = threading.Lock()

    def stream_text(self, task, prompt, cached, user, max_tokens):
        key = "intro" if task == "intro" else user.split("Viết mục: ")[1].split("\n")[0]
        with self.guard:
            self.calls.append(key)
            delay, chunks = self.replies[key].pop(0)
        time.sleep(delay)
        for chunk in chunks:
            if isinstance(chunk, Exception):
                raise chunk
            yield chunk


def run_with(client, llm, store, be, replies):
    article = ready(client, llm, store)
    fake = ByHeading(replies)
    got = list(DraftService(store, be, fake, concurrency=3, refine=False).generate(article, "u"))
    saved = store.get_version(store.get_article(article)["draft_version_id"])["content"]
    return fake, got, saved


def test_sections_written_in_parallel_saved_in_order(client, llm, store, be):
    _, got, saved = run_with(client, llm, store, be, {
        "intro": [(0.3, ["Mở."])], "Một": [(0.15, ["Một."])], "Hai": [(0, ["Hai."])],
    })
    ends = [json.loads(m.split("data: ")[1])["index"] for m in got if m.startswith("event: section_end")]
    assert ends == [1, 0, -1]  # phần nhanh xong trước
    assert saved["draft"]["intro"] == "Mở."
    assert [s["text"] for s in saved["draft"]["sections"]] == ["Một.", "Hai."]


def test_failed_section_gets_one_more_round_then_stays_empty(client, llm, store, be):
    fake, got, saved = run_with(client, llm, store, be, {
        "intro": [(0, ["Mở."])],
        "Một": [(0, [LlmError("502")])] * 4,
        "Hai": [(0, [LlmError("502")]), (0, ["Hai."])],
    })
    assert fake.calls.count("Một") == 4 and fake.calls.count("Hai") == 2
    assert [s["text"] for s in saved["draft"]["sections"]] == ["", "Hai."]
    assert saved["incomplete"] == [0]
    assert any('"error"' in m for m in got if m.startswith("event: section_end"))


def test_a_cut_part_is_written_once_more(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Mục một."], ["nửa chừng", LlmIncomplete("cắt")], ["Mở."], ["Mục hai đủ."]]
    content = generate(client, article)[-1][1]["detail"]["draft"]
    assert content["incomplete"] == [] and content["draft"]["sections"][1]["text"] == "Mục hai đủ."


def test_text_that_stops_mid_sentence_is_written_again(client, llm, store, be):
    article = ready(client, llm, store)
    cut = "Ưu điểm cốt lõi của bao bì đơn vật liệu là loại bỏ hoàn"
    llm.streams = [["Mục một."], [cut], ["Mở."], [cut + " toàn bước tách lớp."]]
    content = generate(client, article)[-1][1]["detail"]["draft"]
    assert content["incomplete"] == [] and content["draft"]["sections"][1]["text"].endswith("tách lớp.")


def test_a_part_cut_twice_keeps_the_longer_text_and_is_marked(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Mục một."], ["nửa chừng", LlmIncomplete("cắt")], ["Mở."], ["nửa", LlmIncomplete("cắt")]]
    be.article_reports = [report("B", quote="nửa chừng")]
    got = generate(client, article)
    assert ("section_end", {"index": 1, "complete": False}) in got
    assert got[-1][1]["detail"]["draft"]["incomplete"] == [1]
    assert got[-1][1]["detail"]["draft"]["draft"]["sections"][1]["text"] == "nửa chừng"
    assert llm.streams == [] and len(llm.asked) == 4


def test_unanswered_questions_are_asked_once_more(client, llm, store, be):
    article = ready(client, llm, store)
    service, asked = DraftService(store, be, ByHeading({h: [(0, [f"{h}."])] for h in ("intro", "Một", "Hai")}), refine=False), []

    def faq(doc, cached, written=(), failures=None):
        asked.append(1)
        return [{"question": "Q", "answer": "Có." if len(asked) == 2 else ""}]

    service._faq = faq
    list(service.generate(article, "u"))
    saved = store.get_version(store.get_article(article)["draft_version_id"])["content"]
    assert len(asked) == 2 and saved["faq"][0]["answer"] == "Có."


def test_writing_checks_with_code_only_and_rewrites_nothing(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [list(p) for p in PARTS]
    be.article_reports = [report("B", quote="Mục một dày.")]
    got = generate(client, article)
    assert "section-fix" not in [t for t, *_ in llm.asked]
    detail = got[-1][1]["detail"]
    assert detail["draftReport"]["passed"] is False
    assert [f["quote"] for f in detail["draftReport"]["findings"]] == ["Mục một dày."]
    assert store.get_article(article)["draft_version_id"] is not None


def test_service_down_stops_at_the_first_part(client, llm, store):
    article = ready(client, llm, store)
    llm.streams = [[LlmError("không gọi được")] for _ in range(6)]
    assert generate(client, article)[-1] == ("error", {"message": "không gọi được"})
    assert store.get_article(article)["draft_version_id"] is None


def test_leaving_midway_keeps_what_was_written(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Một."], ["Hai."], ["Mở."]]
    stream = DraftService(store, be, llm, concurrency=1, refine=False).generate(article, "u")
    for message in stream:
        if message.startswith("event: section_end"):
            break
    stream.close()
    saved = store.get_version(store.get_article(article)["draft_version_id"])["content"]
    assert saved["draft"]["sections"][0]["text"] == "Một." and saved["incomplete"] == [-1, 1]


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
    llm.streams = [["nửa", LlmIncomplete("cắt")], ["Hai ⟦SP-1⟧."], ["Mở."]]
    generate(client, article)
    llm.streams = [["Một viết lại."]]
    got = events(client.post(f"/writing/articles/{article}/draft/sections/0/regenerate", headers=HEADERS))
    detail = got[-1][1]["detail"]
    assert detail["draft"]["draft"]["sections"][0]["text"] == "Một viết lại."
    assert detail["draft"]["incomplete"] == []
    assert detail["draft"]["draft"]["claims"] == []
    assert be.article_calls[-1]["useJudge"] is False


def test_progress_is_reported_as_parts_finish(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [list(p) for p in PARTS]
    got = generate(client, article)
    messages = [d["message"] for n, d in got if n == "status"]
    assert messages == ["AI đang viết 3 phần theo cụm, cụm sau biết các mục trước đã viết gì", "Đang viết cụm 1/2", "Đã xong 1/3 phần", "Đã xong 2/3 phần", "Đang viết cụm 2/2", "Đã xong 3/3 phần", "Đang chấm rule", "Đang gợi ý liên kết…"]
    clusters = [(d["cluster"], d["clusters"]) for n, d in got if n == "status" and "cluster" in d]
    assert clusters == [(1, 2), (2, 2)]
    llm.streams = [["Mục một mới."]]
    again = events(client.post(f"/writing/articles/{article}/draft/sections/0/regenerate", headers=HEADERS))
    assert ("status", {"message": "AI đang viết lại: Một"}) in again


def test_a_heading_written_inside_a_part_never_reaches_the_article(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [
        ["Đoạn dẫn.\n\n### Hai\n\nViết lấn sang mục sau."],
        ["Ý đầu.\n\n#### Ý nhỏ\n\nÝ sau."],
        ["Mở."],
    ]
    draft = generate(client, article)[-1][1]["detail"]["draft"]["draft"]
    assert [s["text"] for s in draft["sections"]] == ["Đoạn dẫn.", "Ý đầu.\n\nÝ sau."]


def test_section_packet_tells_the_writer_the_layout():
    from writer.draft_service import section_packet

    doc = {"outline": {"sections": [
        {"heading": "Các loại", "level": 2, "angle": "Có mấy loại", "mustCover": [], "secondary": [], "targetWords": 200, "format": "bang"},
        {"heading": "Mục hai", "level": 2, "angle": "x", "mustCover": [], "secondary": [], "targetWords": 100},
    ]}}
    assert "Dạng trình bày: bảng" in section_packet(doc, 0)
    assert "Dạng trình bày" not in section_packet(doc, 1)


def test_section_packet_limits_parent_h2_to_an_intro_for_its_own_children():
    from writer.draft_service import section_packet

    doc = {"outline": {"sections": [
        section("Các loại", level=2), section("Màng đen", level=3), section("Màng trắng", level=3),
        section("Các khổ", level=2), section("Khổ 50cm", level=3), section("Cách chọn", level=2),
    ]}}
    packet = section_packet(doc, 0)
    line = next(line for line in packet.splitlines() if line.startswith("Ngay sau là các mục con"))
    assert "(Màng đen; Màng trắng)" in line and "không viết trước nội dung của chúng" in line
    assert "Mục cha" not in packet
    assert "Ngay sau là các mục con" not in section_packet(doc, 1)
    assert "Ngay sau là các mục con" not in section_packet(doc, 5)


def run_cluster(llm, store, be, article, cluster):
    """Chạy generate với concurrency 1 cho chắc thứ tự gọi, rồi lấy bài đã lưu."""
    got = list(DraftService(store, be, llm, concurrency=1, cluster=cluster, refine=False).generate(article, "u"))
    saved = store.get_version(store.get_article(article)["draft_version_id"])["content"]
    return got, saved


def test_a_later_cluster_prompt_contains_the_text_of_earlier_sections(client, llm, store, be):
    article = ready(client, llm, store, "Một", "Hai", "Ba", "Bốn")
    llm.streams = [["Một."], ["Hai."], ["Ba."], ["Bốn."], ["Mở."]]
    run_cluster(llm, store, be, article, cluster=2)
    assert "Các mục đã viết" not in llm.asked[0][1]  # cụm đầu không có gì để đọc
    third = llm.asked[2][1]
    assert "Các mục đã viết" in third and "## Một\nMột." in third and "Hai." in third
    assert "Ba." not in third  # cụm 1 chỉ thấy cụm trước
    fourth = llm.asked[3][1]
    assert "## Hai\nHai." in fourth
    assert "Ba." not in fourth  # hai mục cùng cụm chưa thấy nhau
    intro = llm.asked[4][1]
    assert "Ba." in intro and "Bốn." in intro


def test_the_intro_is_written_after_the_body_and_sees_it(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Một."], ["Hai."], ["Mở."]]
    _, saved = run_cluster(llm, store, be, article, cluster=2)
    intro = llm.asked[2][1]
    assert "## Một\nMột." in intro and "## Hai\nHai." in intro
    assert saved["draft"]["intro"] == "Mở."


def test_cluster_one_runs_sections_one_by_one(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Một."], ["Hai."], ["Mở."]]
    run_cluster(llm, store, be, article, cluster=1)
    assert "Các mục đã viết" not in llm.asked[0][1]
    assert "## Một\nMột." in llm.asked[1][1]


def test_a_failed_section_does_not_block_the_next_cluster(client, llm, store, be):
    article = ready(client, llm, store, "Một", "Hai", "Ba", "Bốn")
    llm.streams = [[LlmError("x")], [LlmError("x")], ["Hai."], ["Ba."], ["Bốn."], ["Mở."]]
    run_cluster(llm, store, be, article, cluster=2)
    saved = store.get_version(store.get_article(article)["draft_version_id"])["content"]
    texts = [s["text"] for s in saved["draft"]["sections"]]
    assert texts[0] == "" and texts[1:] == ["Hai.", "Ba.", "Bốn."]
    # cụm sau vẫn biết mục còn lại của cụm trước đã viết gì
    assert "Hai." in llm.asked[3][1] and "Một." not in llm.asked[3][1]


def test_section_packet_lists_written_sections_before_the_others():
    from writer.parts import INTRO
    from writer.draft_service import section_packet

    doc = {"outline": {"sections": [section("Các loại"), section("Mục hai")]}}
    assert "Các mục đã viết" not in section_packet(doc, 1)
    packet = section_packet(doc, 1, written=(("Các loại", "Có ba loại."),))
    assert "Các mục đã viết (đọc để không nhắc lại, dùng đúng tên gọi đã dùng):" in packet
    assert "## Các loại\nCó ba loại." in packet
    assert packet.index("Các mục đã viết") < packet.index("Các mục khác đã lo")
    assert "## Các loại\nCó ba loại." in section_packet(doc, INTRO, written=(("Các loại", "Có ba loại."),))


def test_regenerate_sees_the_other_sections_text(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Một."], ["Hai."], ["Mở."]]
    generate(client, article)
    llm.streams = [["Một viết lại."]]
    events(client.post(f"/writing/articles/{article}/draft/sections/0/regenerate", headers=HEADERS))
    user = llm.asked[-1][1]
    assert "## Hai\nHai." in user and "## Mở bài\nMở." in user
    assert "Một." not in user  # mục đang viết lại không thấy chính nó


def test_section_packet_marks_the_differentiating_section():
    from writer.draft_service import section_packet

    doc = {"outline": {"sections": [
        {"heading": "Cách tính", "level": 2, "angle": "x", "mustCover": [], "secondary": [], "targetWords": 150, "differentiator": True},
        {"heading": "Mục hai", "level": 2, "angle": "y", "mustCover": [], "secondary": [], "targetWords": 100},
    ]}}
    assert "Mục khác biệt" in section_packet(doc, 0)
    assert "Mục khác biệt" not in section_packet(doc, 1)


REPEATED = "Hộp dày 3 lớp. Hộp dày 3 lớp."


def parse_sse(text):
    out = []
    for block in text.split("\n\n"):
        if block.strip():
            name, data = block.split("\n", 1)
            out.append((name.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    return out


def run_refine(llm, store, be, article, refine=True):
    raw = list(DraftService(store, be, llm, concurrency=1, cluster=2, refine=refine).generate(article, "u"))
    got = parse_sse("".join(raw))
    drafts = [v for v in store.list_versions(article) if v["kind"] == "draft"]
    return got, drafts


@pytest.mark.parametrize(("words", "new_blocker", "revised"), [
    (63, False, True), (63, True, False), (84, False, False), (200, False, False),
])
def test_article_49_thin_section_rewrite(client, llm, store, be, words, new_blocker, revised):
    heading = "Thùng carton A1 phù hợp với trường hợp nào?"
    article = ready(client, llm, store, "Carton là gì?", heading)
    original = "Thùng carton A1 còn gọi là thùng carton thường hoặc thùng mì tôm."
    replacement = "Chọn thùng A1 để đóng hàng nhẹ khi hàng vừa với lòng thùng."
    llm.streams = [["Mục đầu."], [original], ["Mở bài."], [replacement]]
    initial = report("W", quote=heading)
    initial["findings"][0].update(ruleId="WR-03", message=f"Mục dài {words} từ, dự kiến 140 (±40%)")
    be.article_reports = [initial, report("H") if new_blocker else report()]
    _, versions = run_refine(llm, store, be, article, refine=False)
    fixes = [question for task, question, _ in llm.asked if task == "section-fix"]
    assert len(fixes) == int(words < 84)
    if fixes:
        assert f"Viết mục: {heading}" in fixes[0]
        assert "trả lời thẳng heading trong 2 câu đầu" in fixes[0]
    latest = store.get_version(versions[0]["id"])
    assert latest["content"]["draft"]["sections"][1]["text"] == (replacement if revised else original)
    if revised:
        assert versions[0]["note"] == "AI viết thêm mục mỏng: 1 mục"
        assert store.get_version(versions[1]["id"])["content"]["draft"]["sections"][1]["text"] == original


def test_article_49_thin_section_kept_when_rewrite_is_not_longer(client, llm, store, be):
    heading = "Thùng carton A1 phù hợp với trường hợp nào?"
    article = ready(client, llm, store, "Carton là gì?", heading)
    original = "Thùng carton A1 còn gọi là thùng carton thường hoặc thùng mì tôm."
    llm.streams = [["Mục đầu."], [original], ["Mở bài."], ["Chọn thùng A1."]]
    initial = report("W", quote=heading)
    initial["findings"][0].update(ruleId="WR-03", message="Mục dài 63 từ, dự kiến 140 (±40%)")
    still_thin = report("W", quote=heading)
    still_thin["findings"][0].update(ruleId="WR-03", message="Mục dài 20 từ, dự kiến 140 (±40%)")
    be.article_reports = [initial, still_thin]
    _, versions = run_refine(llm, store, be, article, refine=False)
    latest = store.get_version(versions[0]["id"])
    assert latest["content"]["draft"]["sections"][1]["text"] == original
    assert any(task == "section-fix" for task, *_ in llm.asked)


def test_a_section_far_over_its_plan_is_trimmed_and_a_lossy_trim_is_dropped(client, llm, store, be):
    article = ready(client, llm, store, "Một", "Hai")
    target = store.get_version(store.get_article(article)["outline_version_id"])["content"]["outline"]["sections"][0]["targetWords"]
    long_one, long_two = "Thùng carton dày 5 mm. " + "chữ " * target * 2 + "hết.", "Hộp giấy. " + "từ " * target * 2 + "hết."
    kept = "Thùng carton dày 5 mm. " + "gọn " * target + "hết."
    llm.streams = [[long_one], [long_two], ["Mở bài."], [kept], ["Dày 9 mm. " + "gọn " * target + "hết."]]
    llm.answers = [{"edits": []}, {"edits": []}, {"edits": []}, {"images": []}]
    _, versions = run_refine(llm, store, be, article)
    asked = [q for task, q, _ in llm.asked if task == "section-fix"]
    assert len(asked) == 2 and f"cần còn khoảng {target} từ" in asked[0]
    trimmed = next(v for v in versions if v["note"] == "AI rút gọn mục dài: 1 mục")
    texts = sorted(len(s["text"].split()) for s in store.get_version(trimmed["id"])["content"]["draft"]["sections"])
    assert texts[0] <= target * 1.1 < target * 1.9 < texts[1]


def test_an_intro_without_the_keyword_is_rewritten_once(client, llm, store, be):
    article = ready(client, llm, store)
    intro = "Chọn sai kích thước làm hàng xô lệch khi giao, tốn thêm phí chèn lót và mất công đóng lại từ đầu cho mỗi đơn hàng."
    llm.streams = [["Mục một."], ["Mục hai."], [intro], ["Chọn sai thùng carton làm hàng xô lệch khi giao, tốn thêm phí chèn lót và mất công đóng lại từ đầu mỗi đơn."]]
    llm.answers = [{"edits": []}, {"images": []}]
    got, versions = run_refine(llm, store, be, article)
    assert "Chọn sai thùng carton" in got[-1][1]["detail"]["draft"]["draft"]["intro"]
    assert any(v["note"] == "AI đưa từ khóa chính vào mở bài" for v in versions)


def test_a_trim_must_be_shorter_and_keep_tables_keywords_and_most_figures():
    from writer.draft_service import shorter_and_whole

    old = "thùng carton dày 3 mm, chịu 20 kg. " + "chữ " * 90
    good = "thùng carton dày 3 mm, chịu 20 kg. " + "chữ " * 50
    assert shorter_and_whole(old, good, 60, ["thùng carton"])
    assert not shorter_and_whole(old, "chữ " * 57, 60, ["thùng carton"])  # keyword gone
    assert not shorter_and_whole(old, good.replace("20 kg", "25 kg"), 60, [])  # a new figure
    assert not shorter_and_whole(old, "chữ " * 57, 60, [])  # every figure gone
    assert not shorter_and_whole(old, "thùng carton 3 mm 20 kg", 60, [])  # cut to nothing
    assert not shorter_and_whole("| a | b |\n" + old, good, 60, [])  # the table gone


def test_refine_faq_keeps_questions_that_appear_twice():
    from writer.draft_service import FAQ_DUPLICATE_ANSWER, refine_faq

    faq = [{"question": "Q?", "answer": "a1"}, {"question": "Q?", "answer": "a2"}, {"question": "R?", "answer": "b"}]
    findings = [{"ruleId": "WR-84", "message": FAQ_DUPLICATE_ANSWER, "quote": q} for q in ("Q?", "R?")]
    assert [i["answer"] for i in refine_faq(faq, ["Q?", "R?"], findings)] == ["a1", "a2"]


def test_refine_can_remove_only_flagged_link_paragraphs_and_redundant_faqs(client, llm, store, be):
    questions = ["Thùng carton A1 còn được gọi là thùng gì?", "Bảo quản hộp ra sao?", "Cần theo dõi gì khi lưu kho?"]
    article = ready(client, llm, store)
    record = store.get_article(article)
    version = store.get_version(record["outline_version_id"])
    version["content"]["outline"]["faq"] = questions
    store.set_content_field(version["id"], "outline", version["content"]["outline"])
    link_lead = "Nếu cần, bạn có thể đọc hướng dẫn phân biệt các loại hộp carton."
    measured = "Với hàng 5 kg, bạn có thể xem loại thùng phù hợp trong bảng."
    llm.streams = [["Hộp làm từ giấy sóng.\n\n" + link_lead + "\n\n" + measured], ["Hai."], ["Mở."]]
    llm.answers = [
        {"answers": ["Thùng carton thường hoặc thùng mì tôm.", "Bảo quản nơi khô ráo.", "Đo độ ẩm mỗi ngày."]},
        {"edits": [edit(quote=quote, replacement="", kind="dai_dong") for quote in [link_lead, measured]],
         "removeFaq": questions},
    ]
    initial = report("W", "W", "W", "W", "W", "W")
    for finding, (rule_id, quote, message) in zip(initial["findings"], [
        ("WR-83", link_lead, "Câu chỉ để dẫn link"), ("WR-83", measured, "Câu chỉ để dẫn link"),
        ("WR-84", questions[0], "Câu trả lời FAQ lặp lại nội dung thân bài"),
        ("WR-84", questions[2], "Câu mở đầu của FAQ lặp lại nội dung thân bài"),
        ("WR-65", None, "Mật độ"), ("WR-50", None, "Lặp cụm"),
    ]):
        finding.update(ruleId=rule_id, quote=quote, message=message)
    be.article_reports = [initial, report()]
    _, drafts = run_refine(llm, store, be, article)
    latest = store.get_version(drafts[0]["id"])["content"]
    assert latest["draft"]["sections"][0]["text"] == "Hộp làm từ giấy sóng.\n\n" + measured
    assert [item["question"] for item in latest["faq"]] == questions[1:]
    question = next(u for t, u, _ in llm.asked if t == "refine")
    assert "WR-83" in question and "WR-84" in question and "thùng mì tôm" in question
    assert "WR-65" not in question and "WR-50" not in question


def edit(**extra):
    return {"sectionIndex": 0, "quote": REPEATED, "replacement": "Hộp dày 3 lớp.", "reason": "lặp ý", "kind": "lap_y"} | extra


def test_refine_applies_edits_and_saves_a_second_version(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [[REPEATED], ["Hai."], ["Mở."]]
    llm.answers = [{"edits": [edit()]}]
    got, drafts = run_refine(llm, store, be, article)
    assert len(drafts) == 2
    current = store.get_version(store.get_article(article)["draft_version_id"])["content"]
    assert current["draft"]["sections"][0]["text"] == "Hộp dày 3 lớp."
    assert drafts[0]["note"] == "AI biên tập: 1 chỗ"
    refined = [d for n, d in got if n == "refined"]
    assert refined and refined[0]["applied"] == 1 and refined[0]["edits"][0]["kind"] == "lap_y"
    assert got[-1][0] == "done"


def test_the_original_version_stays_restorable(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [[REPEATED], ["Hai."], ["Mở."]]
    llm.answers = [{"edits": [edit()]}]
    _, drafts = run_refine(llm, store, be, article)
    original = min(drafts, key=lambda d: d["id"])
    assert store.get_version(original["id"])["content"]["draft"]["sections"][0]["text"] == REPEATED


def test_a_refine_failure_keeps_the_original_and_still_finishes(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [[REPEATED], ["Hai."], ["Mở."]]
    llm.answers = [LlmError("hỏng")]
    got, drafts = run_refine(llm, store, be, article)
    assert len(drafts) == 1
    assert not any(n == "refined" for n, _ in got) and got[-1][0] == "done"


def test_unsafe_edits_are_not_applied(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [[REPEATED], ["Hai."], ["Mở."]]
    llm.answers = [{"edits": [edit(replacement="Hộp dày 7 lớp.")]}]  # 7 không có trong bài
    got, drafts = run_refine(llm, store, be, article)
    assert len(drafts) == 1 and not any(n == "refined" for n, _ in got)


def test_refine_off_makes_no_call(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [[REPEATED], ["Hai."], ["Mở."]]
    run_refine(llm, store, be, article, refine=False)
    assert not any(task == "refine" for task, *_ in llm.asked)


def test_system_check_error_keeps_written_draft_without_refine(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [[REPEATED], ["Hai."], ["Mở."]]
    failed = report("H")
    failed["findings"][0]["message"] = "CHECK_ERROR: timeout"
    be.article_reports = [failed]
    _, drafts = run_refine(llm, store, be, article)
    assert len(drafts) == 1
    assert not any(task == "refine" for task, *_ in llm.asked)


def test_the_refine_prompt_lists_planned_and_actual_words(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [[REPEATED], ["Hai."], ["Mở."]]
    llm.answers = [{"edits": []}]
    run_refine(llm, store, be, article)
    asked = [a for a in llm.asked if a[0] == "refine"]
    assert asked and "[mục 0] Một (dự kiến 600 từ, đang 8 từ)" in asked[0][1]
    assert "[mục -1] Mở bài" in asked[0][1]


def _two_intent_doc(intents=("commercial", "transactional")):
    return {
        "brief": {"intent": intents[0], "intents": list(intents)},
        "outline": {"sections": [
            {"heading": "So sánh 3 lớp và 5 lớp", "level": 2, "angle": "x", "mustCover": [], "secondary": [], "targetWords": 200,
             "intent": "commercial"},
            {"heading": "Đặt mua thùng", "level": 2, "angle": "y", "mustCover": [], "secondary": [], "targetWords": 200,
             "intent": "transactional"},
            {"heading": "Mục cũ", "level": 2, "angle": "z", "mustCover": [], "secondary": [], "targetWords": 100},
        ]},
    }


def test_section_packet_tells_each_section_its_own_intent():
    from writer.draft_service import section_packet
    doc = _two_intent_doc()
    assert "Ý định của mục này: transactional" in section_packet(doc, 1)
    assert "Ý định của mục này: commercial" in section_packet(doc, 0)
    assert "Ý định của mục này" not in section_packet(doc, 2)  # mục cũ chưa gán intent
    assert "- Đặt mua thùng [transactional]: y" in section_packet(doc, 0)


def test_the_intro_of_a_several_intent_article_gets_the_main_intent():
    from writer.draft_service import section_packet
    from writer.parts import INTRO
    assert "Ý định chính của bài: commercial" in section_packet(_two_intent_doc(), INTRO)


def test_a_one_intent_article_packet_has_no_intent_lines():
    from writer.draft_service import section_packet
    from writer.parts import INTRO
    doc = _two_intent_doc(intents=("commercial",))
    for index in (0, 1, INTRO):
        packet = section_packet(doc, index)
        assert "Ý định" not in packet and "[transactional]" not in packet


def test_written_parts_are_cleaned_and_the_note_says_so(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Bạn tiến hành đo hộp."], ["Hai."], ["Mở."]]
    _, drafts = run_refine(llm, store, be, article, refine=False)
    saved = store.get_version(drafts[0]["id"])["content"]
    assert saved["draft"]["sections"][0]["text"] == "Bạn đo hộp."
    assert drafts[0]["note"] == "AI viết bài · dọn văn 1 chỗ"


def test_cleanup_keeps_the_focus_keyword(client, llm, store, be):
    body = {"focusKeyword": "tiến hành đo thùng", "groupId": 36}
    a = client.post("/writing/articles", json=body, headers=HEADERS).json()
    llm.answers = [outline("Một", "Hai")]
    client.post(f"/writing/articles/{a['id']}/outline/generate", headers=HEADERS)
    client.post(f"/writing/articles/{a['id']}/outline/approve", headers=HEADERS)
    llm.streams = [["Cách tiến hành đo thùng cho đúng."], ["Hai."], ["Mở."]]
    _, drafts = run_refine(llm, store, be, a["id"], refine=False)
    saved = store.get_version(drafts[0]["id"])["content"]
    assert saved["draft"]["sections"][0]["text"] == "Cách tiến hành đo thùng cho đúng."

def test_w_findings_reach_the_refine_pass(client, llm, store, be):
    article = ready(client, llm, store)
    be.article_reports = [
        {"ruleSetVersion": "v1", "passed": True, "findings": [
            {"ruleId": "WR-76", "level": "W", "message": "đuôi treo", "quote": "Hộp dày 3 lớp."},
            {"ruleId": "WR-69", "level": "W", "message": "ít link"}]},
        {"ruleSetVersion": "v1", "passed": True, "findings": [
            {"ruleId": "WR-69", "level": "W", "message": "ít link"}]},
    ]
    llm.streams = [[REPEATED], ["Hai."], ["Mở."]]
    llm.answers = [{"edits": [edit()]}]
    _, drafts = run_refine(llm, store, be, article)
    refine_prompt = next(u for t, u, _ in llm.asked if t == "refine")
    assert "<loi>" in refine_prompt and "WR-76" in refine_prompt and "WR-69" not in refine_prompt
    content = store.get_version(drafts[0]["id"])["content"]
    assert content["autoFixed"]["count"] == 1 and content["autoFixed"]["ruleIds"] == ["WR-76"]

def test_no_findings_means_no_loi_block(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [[REPEATED], ["Hai."], ["Mở."]]
    llm.answers = [{"edits": []}]
    run_refine(llm, store, be, article)
    assert "<loi>" not in next(u for t, u, _ in llm.asked if t == "refine")


def test_figures_written_in_words_are_asked_again_in_digits(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Mục một."], ["Từ năm hai nghìn không mươi, sáu mươi phần trăm."], ["Mở."], ["Từ năm 2030, 60%."]]
    llm.streams[2], llm.streams[3] = llm.streams[3], llm.streams[2]
    content = generate(client, article)[-1][1]["detail"]["draft"]
    assert content["draft"]["sections"][1]["text"] == "Từ năm 2030, 60%."
    assert "chữ số" in llm.asked[2][1]

    llm.streams = [["Ngày bốn tháng mười."], ["Ngày 4/10."]]
    got = events(client.post(f"/writing/articles/{article}/draft/sections/0/regenerate", headers=HEADERS))
    assert got[-1][1]["detail"]["draft"]["draft"]["sections"][0]["text"] == "Ngày 4/10."


@pytest.mark.parametrize("text,found", [
    ("ít nhất sáu mươi phần trăm người mua", "sáu mươi phần trăm"),
    ("từ ngày mười hai tháng tám năm hai nghìn", "ngày mười hai tháng tám"),
    ("đến năm hai mươi ba mươi yêu cầu", "năm hai mươi ba mươi"),
    ("chia làm ba phần, hạn dùng mười hai đến hai mươi bốn tháng", ""),
    ("Trong năm, hai bên ký năm hai hợp đồng; giảm 60% từ ngày 1/1/2024", ""),
])
def test_only_figures_in_words_are_found(text, found):
    assert spelled_figures(text) == found


def test_an_excerpt_already_in_the_shared_blocks_is_not_sent_again():
    from writer.draft_service import section_packet

    excerpt = "Cuộn bóng khí khổ 20–150 cm <hạt 10 mm>"
    doc = {"evidence": [{"id": "ev_1", "title": "website: Cuộn bóng khí", "excerpt": excerpt}],
           "outline": {"sections": [section("Các khổ", sourceIds=["ev_1"])]}}
    shared = ["<tham_khao>\nCuộn bóng khí khổ 20–150 cm ‹hạt 10 mm›\n</tham_khao>"]
    assert "20–150 cm" in section_packet(doc, 0)
    packet = section_packet(doc, 0, shared=shared)
    assert "20–150 cm" not in packet and "website: Cuộn bóng khí" in packet
    assert "20–150 cm" in section_packet(doc, 0, shared=["<tham_khao>\nnguồn khác\n</tham_khao>"])


def test_a_section_is_told_which_page_it_can_link_to():
    from writer.draft_service import section_packet
    section = {"heading": "Cấu tạo", "level": 2, "targetWords": 200, "mustCover": ["Sóng B"], "linkTargets": [
        {"targetId": "post:1", "title": "Hộp carton sóng là gì? Đặc điểm", "url": "https://h/1", "kind": "post"},
        {"targetId": "ext:0", "title": "Giấy trên Wikipedia", "url": "https://w/1", "kind": "external"}]}
    packet = section_packet({"brief": {"intents": []}, "outline": {"focusKeyword": "hộp giày", "sections": [section]}}, 0)
    assert '"Hộp carton sóng là gì"' in packet and "Wikipedia" not in packet
