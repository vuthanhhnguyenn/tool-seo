"""One keyword, several articles written whole in the background."""
import threading
import time

from fakes import HEADERS, outline, report

from writer.errors import ApiError
from writer.series_service import write_whole
from writer.sse import event

FORM = {"focusKeyword": "thùng carton", "groupId": 1, "intent": "informational", "notes": "Viết cho shop nhỏ", "ideaLinkUrls": []}


def angle(name):
    return {"name": name, "reader": "chủ shop", "promise": "chọn được cỡ", "structure": "từ hàng tới thùng",
            "opening": "một đơn bị móp", "avoid": "định nghĩa dài"}


def wait_for(store, ids, seconds=10):
    end = time.monotonic() + seconds
    while time.monotonic() < end and not all(store.runs[i].finished for i in ids):
        time.sleep(0.02)
    assert all(store.runs[i].finished for i in ids)


def test_each_angle_becomes_a_whole_draft(client, llm, store):
    llm.answers = [{"angles": [angle("Từ món hàng tới cỡ thùng"), angle("Lỗi hay gặp khi đóng hàng")]}, outline(), outline()]
    llm.streams = [["Một."], ["Hai."], ["Mở bài."]] * 2
    got = client.post("/writing/articles/series", json={"article": FORM, "count": 2}, headers=HEADERS)
    assert got.status_code == 200, got.text
    made = got.json()["articles"]
    assert [m["angle"] for m in made] == ["Từ món hàng tới cỡ thùng", "Lỗi hay gặp khi đóng hàng"]
    ids = [m["id"] for m in made]
    wait_for(store, ids)
    for article_id, other in zip(ids, ("Lỗi hay gặp khi đóng hàng", "Từ món hàng tới cỡ thùng")):
        article = store.get_article(article_id)
        assert article["draft_version_id"], "".join(store.runs[article_id].read())
        assert article["notes"].startswith("Viết cho shop nhỏ") and f"đã nhận góc: {other}" in article["notes"]
        assert store.try_lock(article_id)


def test_too_few_angles_creates_nothing(client, llm, store):
    llm.answers = [{"angles": [angle("Một góc"), angle("một góc")]}]
    got = client.post("/writing/articles/series", json={"article": FORM, "count": 2}, headers=HEADERS)
    assert got.status_code == 502
    assert store.list_articles(None, None) == []


def test_a_blocked_outline_waits_for_the_user_and_lets_the_next_article_go():
    def refuse():
        raise ApiError(409, "OUTLINE_BLOCKED", "Dàn ý còn lỗi")

    turn = threading.Semaphore(1)

    def outline_events():
        yield event("done", {})
    got = list(write_whole(outline_events(), refuse, lambda: iter(()), turn))
    assert got[-1].startswith("event: error") and not any(e.startswith("event: done") for e in got)
    assert turn.acquire(blocking=False)


def test_each_keyword_becomes_a_whole_draft(client, llm, store):
    llm.answers = [outline(), outline()]
    llm.streams = [["Một."], ["Hai."], ["Mở bài."]] * 2
    forms = [FORM, FORM | {"focusKeyword": "băng dính trong"}]
    got = client.post("/writing/articles/many", json={"articles": forms}, headers=HEADERS)
    assert got.status_code == 200, got.text
    made = got.json()["articles"]
    assert [m["keyword"] for m in made] == ["thùng carton", "băng dính trong"]
    wait_for(store, [m["id"] for m in made])
    assert all(store.get_article(m["id"])["draft_version_id"] for m in made)


def test_a_blocked_outline_among_many_is_repaired_too(client, llm, be, store):
    be.outline_reports = [report("H"), report("H"), report()]
    llm.answers, llm.streams = [outline()] * 3, [["Một."], ["Hai."], ["Mở bài."]]
    made = client.post("/writing/articles/many", json={"articles": [FORM]}, headers=HEADERS).json()["articles"]
    wait_for(store, [made[0]["id"]])
    assert store.get_article(made[0]["id"])["draft_version_id"]


def test_a_repeated_keyword_creates_nothing(client, store):
    got = client.post("/writing/articles/many", json={"articles": [FORM, FORM | {"focusKeyword": " Thùng  carton"}]}, headers=HEADERS)
    assert got.status_code == 400
    assert store.list_articles(None, None) == []
