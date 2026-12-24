"""An AI job keeps going without its page, and the page can pick it up again."""
import threading
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone

import pytest
from fakes import HEADERS, events

from writer.errors import ApiError
from writer.presence import Presence, Visit
from writer.sse import current_run, event, locked_sse

CHOICE: ContextVar[str] = ContextVar("choice", default="none")


class Job:
    def __init__(self):
        self.go, self.closed = threading.Event(), False

    def __call__(self):
        try:
            yield event("status", {"message": "Đang nghĩ"})
            self.go.wait(5)
            yield event("status", {"message": CHOICE.get()})
            yield event("done", {})
        finally:
            self.closed = True


def names(run, start=0):
    return [chunk.split("\n")[0] for chunk in run.read(start) if not chunk.startswith(":")]


def test_a_job_outlives_its_reader_and_can_be_read_again_from_any_event(store):
    job, token = Job(), CHOICE.set("claude")
    try:
        locked_sse(store, 1, job)  # nobody ever reads this response
    finally:
        CHOICE.reset(token)
    run = current_run(store, 1)
    assert not store.try_lock(1)
    job.go.set()
    assert names(run) == ["event: status", "event: status", "event: done"]
    assert names(run, 2) == ["event: done"]
    assert '"claude"' in "".join(run.read(1))  # the request's choice of model travels along
    assert job.closed and store.try_lock(1)


def test_stopping_closes_the_job_and_frees_the_article(store):
    job = Job()
    locked_sse(store, 1, job)
    run = current_run(store, 1)
    threading.Timer(0.05, job.go.set).start()
    run.stop()
    assert run.finished and job.closed and store.try_lock(1)
    assert "event: done" not in names(run)


def test_a_crash_ends_with_an_error_event_and_frees_the_article(store):
    def crash():
        yield event("status", {"message": "Đang nghĩ"})
        raise RuntimeError("bí mật")

    locked_sse(store, 1, crash)
    text = "".join(current_run(store, 1).read())
    assert "event: error" in text and "bí mật" not in text
    assert store.try_lock(1)


def test_the_run_routes(client, store):
    url = "/writing/articles/1/run"
    missing = client.get(url, headers=HEADERS)
    assert (missing.status_code, missing.json()["code"]) == (404, "NO_RUN")
    with pytest.raises(ApiError):
        current_run(store, 1)
    job = Job()
    job.go.set()
    locked_sse(store, 1, job)
    assert [name for name, _ in events(client.get(url, headers=HEADERS))] == ["status", "status", "done"]
    assert client.post(f"{url}/stop", headers=HEADERS).status_code == 204


def test_pages_see_each_other_and_the_running_job(store):
    now = [0.0]
    presence = Presence(clock=lambda: now[0])
    lan = Visit(visitor="visitor-lan", name="Lan", article_id=1, writing=True)
    an = Visit(visitor="visitor-an", name="An", article_id=1)
    job = Job()
    locked_sse(store, 1, job)
    next(chunk for chunk in current_run(store, 1).read() if "Đang nghĩ" in chunk)

    assert presence.report(lan, "local@seo-tool", store)["people"] == []
    seen = presence.report(an, "local@seo-tool", store)
    assert seen["people"] == [{"name": "Lan", "articleId": 1, "writing": True}]
    assert seen["runs"] == [{"articleId": 1, "message": "Đang nghĩ", "seconds": 0}]

    job.go.set()
    names(current_run(store, 1))
    now[0] = 40  # Lan's page went quiet
    assert presence.report(an, "local@seo-tool", store) == {"people": [], "runs": [], "cutOff": []}
    # With login on, the account's name counts, not what the page says.
    presence.report(lan, "lan@hupuna.com", store)
    assert presence.report(an, "local@seo-tool", store)["people"][0]["name"] == "lan@hupuna.com"
    # Looking at the list is not being in an article.
    presence.report(Visit(visitor="visitor-lan", name="Lan"), "local@seo-tool", store)
    assert presence.report(an, "local@seo-tool", store)["people"] == []


def test_the_presence_route(client):
    body = {"visitor": "visitor-an", "name": "An", "articleId": None}
    assert client.post("/writing/articles/presence", json=body, headers=HEADERS).json() == {"people": [], "runs": [], "cutOff": []}


def test_a_job_whose_server_died_is_reported_until_the_article_changes(store):
    article = store.create_article({"focus_keyword": "hộp carton"}, "me")
    job = Job()
    locked_sse(store, article, job)
    seen = lambda: Presence().report(Visit(visitor="v" * 8, name="An"), "me", store)["cutOff"]
    assert store.articles.find_one({"_id": article})["run_alive_at"] and seen() == []
    job.go.set()
    assert current_run(store, article).read() and "event: done" in names(current_run(store, article))
    assert "run_alive_at" not in store.articles.find_one({"_id": article})  # ended by itself

    old = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    store.articles.update_one({"_id": article}, {"$set": {"run_alive_at": old, "updated_at": old}})
    assert seen() == [article]
    store.update_article(article, status="draft")  # the user went on by hand
    assert seen() == []


def test_failing_to_save_the_sign_of_life_still_frees_the_article(store, monkeypatch):
    def broken(article_id, alive):
        if not alive:
            raise RuntimeError("mất kết nối")
    monkeypatch.setattr(store, "mark_run", broken)
    job = Job()
    job.go.set()
    locked_sse(store, 1, job)
    assert "event: done" in names(current_run(store, 1)) and store.try_lock(1)
