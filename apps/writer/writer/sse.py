import contextvars
import json
import logging
import os
import threading
import time
from collections.abc import Callable, Iterator

import httpx
from fastapi.responses import StreamingResponse

from writer.errors import ApiError
from writer.store import Store

log = logging.getLogger(__name__)

HEARTBEAT_SECONDS = 5
# How often a running job says it is alive, see Store.cut_off_runs.
ALIVE_SECONDS = 20
# Render puts a free server to sleep after 15 minutes without a request, also while it writes a batch.
AWAKE_SECONDS = 300
# How long a new job waits for a save of the same article.
SAVE_WAIT = 8.0
# Finished jobs kept so that a page that lost its connection still gets the ending.
KEPT_RUNS = 20
# Safari holds back the first bytes of a small answer.
PADDING = f":{' ' * 2048}\n\n"
HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}


def event(name: str, data: dict) -> str:
    return f"event: {name}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def acquire(store: Store, article_id: int, wait: float = 0) -> None:
    until = time.monotonic() + wait
    while not store.try_lock(article_id):
        if time.monotonic() >= until:
            raise ApiError(409, "BUSY", "Bài đang có một lượt AI khác chạy. Hãy chờ lượt đó xong rồi bấm lại")
        time.sleep(0.2)


class Run:
    """An AI job in its own thread. It outlives the page that started it: phones drop the connection
    as soon as the user switches apps, and the page then reads on from where it was."""

    def __init__(self, events: Iterator[str], release: Callable[[], None], failed: Callable[[str], None] = lambda message: None):
        self._events, self._release, self._failed = events, release, failed
        self._sent: list[str] = []
        self._changed = threading.Condition()
        self._stopping = False
        self._finished = False
        self._began = time.monotonic()
        self.message = ""
        # The chosen model and the owner's password live in context variables of the request.
        context = contextvars.copy_context()
        threading.Thread(target=context.run, args=(self._work,), daemon=True).start()

    @property
    def finished(self) -> bool:
        return self._finished

    @property
    def seconds(self) -> int:
        return int(time.monotonic() - self._began)

    def _send(self, item: str) -> None:
        if item.startswith("event: status\n"):
            self.message = json.loads(item.split("data: ", 1)[1]).get("message") or self.message
        elif item.startswith("event: error\n") and not self._stopping:
            try:  # before the page hears of it, because the page then reloads the article
                self._failed(json.loads(item.split("data: ", 1)[1]).get("message") or "AI lỗi")
            except Exception:
                log.exception("Chưa ghi được lý do lượt AI dừng")
        with self._changed:
            self._sent.append(item)
            self._changed.notify_all()

    def _work(self) -> None:
        try:
            for item in self._events:
                if self._stopping:
                    self._send(event("error", {"message": "Lượt AI đã được dừng"}))
                    break
                self._send(item)
        except Exception:
            log.exception("Lượt AI dừng vì lỗi ngoài dự kiến")
            self._send(event("error", {"message": "Lượt AI gặp lỗi ngoài dự kiến, hãy thử lại"}))
        finally:
            try:
                self._events.close()  # stops the AI call and lets the job keep what it has
            except Exception:
                log.exception("Không đóng được lượt AI")
            finally:
                self._release()
                with self._changed:
                    self._finished = True
                    self._changed.notify_all()

    def stop(self, wait: float = 10) -> None:
        self._stopping = True
        self.message = "Đang dừng"
        with self._changed:
            self._changed.wait_for(lambda: self._finished, wait)

    def read(self, start: int = 0) -> Iterator[str]:
        """Everything from event number `start` until the end, with a sign of life while the AI thinks."""
        yield PADDING
        while True:
            with self._changed:
                self._changed.wait_for(lambda: len(self._sent) > start or self._finished, HEARTBEAT_SECONDS)
                fresh, finished = self._sent[start:], self._finished
            start += len(fresh)
            yield from fresh
            if finished:
                return
            if not fresh:
                yield ": ping\n\n"


def _keep_alive(run: Run, sign: Callable[[], None], over: threading.Event) -> None:
    url, asked = os.environ.get("RENDER_EXTERNAL_URL"), 0
    while not over.wait(ALIVE_SECONDS):
        try:
            sign()
            if url and run.seconds - asked >= AWAKE_SECONDS:
                asked = run.seconds
                httpx.get(f"{url}/writing/health", timeout=20)
        except Exception:
            log.warning("Chưa ghi được dấu hiệu lượt AI còn chạy", exc_info=True)


def locked_sse(store: Store, article_id: int, events: Callable[[], Iterator[str]]) -> StreamingResponse:
    """Streams a job that holds the article, so two writers never interleave."""
    return sse(_start(store, article_id, events).read())


def start_run(store: Store, article_id: int, events: Iterator[str]) -> None:
    """The same job with no page listening yet."""
    _start(store, article_id, lambda: events)


def _start(store: Store, article_id: int, events: Callable[[], Iterator[str]]) -> Run:
    # Another job is refused at once; an autosave or a rule check ends within seconds.
    running = store.runs.get(article_id)
    acquire(store, article_id, 0 if running and not running.finished else SAVE_WAIT)
    over, guard = threading.Event(), threading.Lock()

    def sign() -> None:
        with guard:  # never after the job took its sign away
            if not over.is_set():
                store.mark_run(article_id, True)

    def release() -> None:
        try:
            with guard:
                over.set()
                store.mark_run(article_id, False)
        except Exception:
            log.exception("Chưa xóa được dấu hiệu lượt AI của bài %s", article_id)
        finally:
            store.unlock(article_id)

    try:
        sign()
        store.set_run_error(article_id, None)
        run = Run(events(), release, lambda message: store.set_run_error(article_id, message))
    except Exception:
        release()
        raise
    threading.Thread(target=_keep_alive, args=(run, sign, over), daemon=True).start()
    store.runs.pop(article_id, None)
    store.runs[article_id] = run
    for old in [key for key, value in list(store.runs.items()) if value.finished][:-KEPT_RUNS]:
        store.runs.pop(old, None)
    return run


def current_run(store: Store, article_id: int) -> Run:
    run = store.runs.get(article_id)
    if not run:  # also after a restart: the job is gone with the process
        raise ApiError(404, "NO_RUN", "Bài này không có lượt AI nào đang chạy")
    return run


def sse(events: Iterator[str]) -> StreamingResponse:
    """Streams events without holding the article: the endpoint saves nothing, so autosave keeps working."""
    return StreamingResponse(events, media_type="text/event-stream", headers=HEADERS)
