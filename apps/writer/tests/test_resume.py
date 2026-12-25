"""AI hết lượt giữa chừng: dừng ngay, nói rõ còn thiếu gì, rồi viết nốt mà không đụng phần đã có."""

import json

import pytest
from fakes import HEADERS, events, outline
from test_draft import ByHeading, generate, ready

from writer import draft_service
from writer.draft_service import DraftService
from writer.llm import Llm, LlmError
from writer.openai_compat import OpenAiCompatError
from writer.prompts import load_prompt

HEADINGS = ("Một", "Hai", "Ba", "Bốn", "Năm")


@pytest.fixture(autouse=True)
def no_wait(monkeypatch):
    monkeypatch.setattr(draft_service, "RETRY_WAIT", 0)


def out_of_quota():
    error = LlmError("Không gọi được Claude của bạn: đã chạm giới hạn sử dụng")
    error.stops = True
    return error


def run(store, be, article, replies, **options):
    fake = ByHeading(replies)
    got = list(DraftService(store, be, fake, concurrency=1, refine=False).generate(article, "u", **options))
    return fake, [(g.split("\n")[0].removeprefix("event: "), json.loads(g.split("data: ", 1)[1])) for g in got]


def draft_of(store, article):
    return store.get_version(store.get_article(article)["draft_version_id"])


def halfway(client, llm, store, be):
    article = ready(client, llm, store, *HEADINGS)
    fake, got = run(store, be, article, {"Một": [(0, ["Một."])], "Hai": [(0, ["Hai."])], "Ba": [(0, [out_of_quota()])], "Bốn": [(0, [out_of_quota()])]})
    return article, fake, got


def test_out_of_quota_stops_at_once_and_keeps_what_is_written(client, llm, store, be):
    article, fake, got = halfway(client, llm, store, be)
    assert fake.calls == ["Một", "Hai", "Ba", "Bốn"]  # no second try, no call for "Năm" and the opening
    name, last = got[-1]
    assert name == "error" and "giới hạn" in last["message"] and "còn thiếu 4 phần" in last["message"]
    saved = draft_of(store, article)
    assert [s["text"] for s in saved["content"]["draft"]["sections"]] == ["Một.", "Hai.", "", "", ""]
    assert saved["content"]["incomplete"] == [-1, 2, 3, 4]
    assert saved["report"]["passed"] is False
    assert "viết dở, còn thiếu 4 phần" in saved["note"]


def test_resume_writes_only_the_missing_parts(client, llm, store, be):
    article, _, _ = halfway(client, llm, store, be)
    content = draft_of(store, article)["content"]
    content["draft"] |= {"title": "Tiêu đề tôi sửa", "h1": "H1 tôi sửa", "slug": "slug-toi-sua"}
    content["links"] = [{"sectionIndex": 0, "anchor": "Một", "url": "https://hupuna.com/a", "kind": "internal"}]
    version = store.add_version(article, "draft", content, None, "user", "Người sửa bài", "u")
    store.update_article(article, draft_version_id=version)
    fake, got = run(store, be, article, {"Ba": [(0, ["Ba."])], "Bốn": [(0, ["Bốn."])], "Năm": [(0, ["Năm."])], "intro": [(0, ["Mở."])]}, resume=True)
    assert fake.calls == ["Ba", "Bốn", "Năm", "intro"] and got[-1][0] == "done"
    done = draft_of(store, article)
    assert [s["text"] for s in done["content"]["draft"]["sections"]] == ["Một.", "Hai.", "Ba.", "Bốn.", "Năm."]
    assert (done["content"]["draft"]["title"], done["content"]["draft"]["h1"], done["content"]["draft"]["slug"]) == ("Tiêu đề tôi sửa", "H1 tôi sửa", "slug-toi-sua")
    assert done["content"]["incomplete"] == [] and done["report"]["passed"] is True
    assert [link["url"] for link in done["content"]["links"]] == ["https://hupuna.com/a"]
    # Both the kept and the new parts reach a page that shows the writing live.
    assert {d["index"] for n, d in got if n == "section_end" and d["complete"]} == {-1, 0, 1, 2, 3, 4}


def test_resume_also_rewrites_a_section_cut_mid_sentence(client, llm, store, be):
    article, _, _ = halfway(client, llm, store, be)
    content = draft_of(store, article)["content"]
    content["draft"]["sections"][0]["text"] = "Ưu điểm cốt lõi của bao bì đơn vật liệu là loại bỏ hoàn"
    version = store.add_version(article, "draft", content, None, "ai", "bản cũ", "u")
    store.update_article(article, draft_version_id=version)
    fake, _ = run(store, be, article, {h: [(0, [f"{h}."])] for h in ("Một", "Ba", "Bốn", "Năm", "intro")}, resume=True)
    assert fake.calls == ["Một", "Ba", "Bốn", "Năm", "intro"]


def test_resume_that_fails_again_loses_nothing(client, llm, store, be):
    article, _, _ = halfway(client, llm, store, be)
    before = draft_of(store, article)["content"]["draft"]
    _, got = run(store, be, article, {"Ba": [(0, [out_of_quota()])], "Bốn": [(0, [out_of_quota()])]}, resume=True)
    assert got[-1][0] == "error"
    assert draft_of(store, article)["content"]["draft"] == before


def test_resume_refuses_a_whole_article_and_a_changed_outline(client, llm, store, be):
    article, _, _ = halfway(client, llm, store, be)
    row = store.get_article(article)
    doc = store.get_version(row["outline_version_id"])["content"]
    doc["outline"]["sections"][0]["heading"] = "Khác"
    changed = store.add_version(article, "outline", doc, None, "user", "sửa", "u")
    store.update_article(article, outline_version_id=changed)
    _, got = run(store, be, article, {}, resume=True)
    assert got[-1][0] == "error" and "Dàn ý đã đổi" in got[-1][1]["message"]

    whole = ready(client, llm, store)
    run(store, be, whole, {"Một": [(0, ["Một."])], "Hai": [(0, ["Hai."])], "intro": [(0, ["Mở."])]})
    _, got = run(store, be, whole, {}, resume=True)
    assert "không còn phần nào thiếu" in got[-1][1]["message"]


def test_the_reason_stays_with_the_article_until_a_job_ends_well(client, llm, store):
    article = ready(client, llm, store)
    llm.streams = [[out_of_quota()], [out_of_quota()]]
    assert generate(client, article)[-1][0] == "error"
    assert "giới hạn" in client.get(f"/writing/articles/{article}", headers=HEADERS).json()["runError"]
    llm.streams = [["Một."], ["Hai."], [out_of_quota()]]
    generate(client, article)
    row = client.get("/writing/articles", headers=HEADERS).json()[0]
    assert (row["missingParts"], "giới hạn" in row["runError"]) == (1, True)
    llm.streams = [["Mở."]]
    got = events(client.post(f"/writing/articles/{article}/draft/generate", json={"resume": True}, headers=HEADERS))
    assert got[-1][0] == "done"
    row = client.get("/writing/articles", headers=HEADERS).json()[0]
    assert (row["missingParts"], row["runError"]) == (0, None)


def test_a_failed_outline_says_why_after_a_reload(client, llm, store):
    made = client.post("/writing/articles", json={"focusKeyword": "thùng carton", "groupId": 36}, headers=HEADERS).json()
    llm.answers = [out_of_quota()]
    client.post(f"/writing/articles/{made['id']}/outline/generate", headers=HEADERS)
    assert "giới hạn" in client.get(f"/writing/articles/{made['id']}", headers=HEADERS).json()["runError"]
    llm.answers = [outline()]
    client.post(f"/writing/articles/{made['id']}/outline/generate", headers=HEADERS)
    assert "runError" not in client.get(f"/writing/articles/{made['id']}", headers=HEADERS).json()


@pytest.mark.parametrize("error,stops", [
    (OpenAiCompatError(409, "Gói Claude đã chạm giới hạn", "limit"), True),
    (OpenAiCompatError(409, "Chưa đăng nhập", "auth"), True),
    (OpenAiCompatError(409, "Claude Code dừng giữa chừng", "other"), False),
    (OpenAiCompatError(402, "Insufficient credits"), True),
    (OpenAiCompatError(429, "You exceeded your current quota"), True),
    (OpenAiCompatError(502, "Bad gateway"), False),
])
def test_only_errors_that_repeat_stop_the_article(store, error, stops):
    class Broken:
        class messages:
            @staticmethod
            def stream(**_):
                raise error

    model = Llm(store, Broken, {"writing": "m", "polish": "m"}, sleep=lambda _: None)
    with pytest.raises(LlmError) as failure:
        list(model.stream_text("section", load_prompt("writer", task="section"), [], "x", 10))
    assert failure.value.stops is stops
