import json
import threading
import time

import pytest
from fakes import HEADERS, FakeLlm, events, outline, report

from writer import draft_service
from writer.draft_service import DraftService
from writer.llm import LlmError, LlmIncomplete


@pytest.fixture(autouse=True)
def no_wait(monkeypatch):
    monkeypatch.setattr(draft_service, "RETRY_WAIT", 0)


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


def test_parts_stream_in_order_without_markers(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [list(p) for p in PARTS]
    got = generate(client, article)
    order = [(n, d.get("index")) for n, d in got if n in ("section_start", "section_end")]
    assert order == [("section_start", -1), ("section_end", -1), ("section_start", 0), ("section_end", 0), ("section_start", 1), ("section_end", 1)]
    deltas = "".join(d["text"] for n, d in got if n == "delta")
    assert "⟦" not in deltas and "⟧" not in deltas
    assert [n for n, _ in got][-2:] == ["report", "done"]
    draft = got[-1][1]["detail"]["draft"]
    assert draft["draft"]["intro"] == "Mở bài về thùng. Hết."
    assert [s["text"] for s in draft["draft"]["sections"]] == ["Mục một dày.", "Mục hai."]
    assert draft["draft"]["claims"] == []
    assert (draft["incomplete"], got[-1][1]["detail"]["status"]) == ([], "draft")
    assert len(be.article_calls) == 1 and be.article_calls[0]["useJudge"] is False
    assert [t for t, *_ in llm.asked] == ["intro", "section", "section"]
    cached = {json.dumps(c, ensure_ascii=False) for _, _, c in llm.asked}
    assert len(cached) == 1  # the cached block is the same for every part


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
    first = llm.asked[1][1]
    assert "Viết mục: Một" in first
    assert first.split("Các mục khác đã lo")[1].count("- Hai:") == 1 and "- Một:" not in first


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
    got = list(DraftService(store, be, fake, concurrency=3).generate(article, "u"))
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


def test_failed_section_retried_once_then_left_empty(client, llm, store, be):
    fake, got, saved = run_with(client, llm, store, be, {
        "intro": [(0, ["Mở."])],
        "Một": [(0, [LlmError("502")]), (0, [LlmError("502")])],
        "Hai": [(0, [LlmError("429")]), (0, ["Hai."])],
    })
    assert fake.calls.count("Một") == 2 and fake.calls.count("Hai") == 2
    assert [s["text"] for s in saved["draft"]["sections"]] == ["", "Hai."]
    assert saved["incomplete"] == [0]
    assert any('"error"' in m for m in got if m.startswith("event: section_end"))


def test_a_cut_part_is_marked_incomplete_and_not_rewritten(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [["Mở."], ["Mục một."], ["nửa chừng", LlmIncomplete("cắt")]]
    be.article_reports = [report("B", quote="nửa chừng")]
    got = generate(client, article)
    assert ("section_end", {"index": 1, "complete": False}) in got
    assert got[-1][1]["detail"]["draft"]["incomplete"] == [1]
    assert llm.streams == [] and len(llm.asked) == 3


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
    llm.streams = [["Mở."], ["Một."], ["Hai."]]
    stream = DraftService(store, be, llm, concurrency=1).generate(article, "u")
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
    assert detail["draft"]["draft"]["claims"] == []
    assert be.article_calls[-1]["useJudge"] is False


def test_progress_is_reported_as_parts_finish(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [list(p) for p in PARTS]
    got = generate(client, article)
    messages = [d["message"] for n, d in got if n == "status"]
    assert messages == ["AI đang viết 3 phần cùng lúc", "Đã xong 1/3 phần", "Đã xong 2/3 phần", "Đã xong 3/3 phần", "Đang chấm rule"]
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


def test_section_packet_tells_the_writer_the_layout():
    from writer.draft_service import section_packet

    doc = {"outline": {"sections": [
        {"heading": "Các loại", "level": 2, "angle": "Có mấy loại", "mustCover": [], "secondary": [], "targetWords": 200, "format": "bang"},
        {"heading": "Mục hai", "level": 2, "angle": "x", "mustCover": [], "secondary": [], "targetWords": 100},
    ]}}
    assert "Dạng trình bày: bảng" in section_packet(doc, 0)
    assert "Dạng trình bày" not in section_packet(doc, 1)


def test_section_packet_marks_the_differentiating_section():
    from writer.draft_service import section_packet

    doc = {"outline": {"sections": [
        {"heading": "Cách tính", "level": 2, "angle": "x", "mustCover": [], "secondary": [], "targetWords": 150, "differentiator": True},
        {"heading": "Mục hai", "level": 2, "angle": "y", "mustCover": [], "secondary": [], "targetWords": 100},
    ]}}
    assert "Mục khác biệt" in section_packet(doc, 0)
    assert "Mục khác biệt" not in section_packet(doc, 1)
