import contextvars
import json
import logging
import threading
import time
from collections.abc import Callable, Iterator

from fastapi.responses import StreamingResponse

from writer.errors import ApiError
from writer.store import Store

log = logging.getLogger(__name__)

HEARTBEAT_SECONDS = 5
# Finished jobs kept so that a page that lost its connection still gets the ending.
KEPT_RUNS = 20
# Safari holds back the first bytes of a small answer.
PADDING = f":{' ' * 2048}\n\n"
HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}


def event(name: str, data: dict) -> str:
    return f"event: {name}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def acquire(store: Store, article_id: int) -> None:
    if not store.try_lock(article_id):
        raise ApiError(409, "BUSY", "Bài đang được AI xử lý")


class Run:
    """An AI job in its own thread. It outlives the page that started it: phones drop the connection
    as soon as the user switches apps, and the page then reads on from where it was."""

    def __init__(self, events: Iterator[str], release: Callable[[], None]):
        self._events, self._release = events, release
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


def locked_sse(store: Store, article_id: int, events: Callable[[], Iterator[str]]) -> StreamingResponse:
    """Streams a job that holds the article, so two writers never interleave."""
    return sse(_start(store, article_id, events).read())


def start_run(store: Store, article_id: int, events: Iterator[str]) -> None:
    """The same job with no page listening yet."""
    _start(store, article_id, lambda: events)


def _start(store: Store, article_id: int, events: Callable[[], Iterator[str]]) -> Run:
    acquire(store, article_id)
    run = Run(events(), lambda: store.unlock(article_id))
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
