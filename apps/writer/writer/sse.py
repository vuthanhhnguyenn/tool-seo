import json
from collections.abc import Callable, Iterator

from fastapi.responses import StreamingResponse

from writer.errors import ApiError
from writer.store import Store

HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}


def event(name: str, data: dict) -> str:
    return f"event: {name}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def acquire(store: Store, article_id: int) -> None:
    if not store.try_lock(article_id):
        raise ApiError(409, "BUSY", "Bài đang được AI xử lý")


class _Locked(StreamingResponse):
    def __init__(self, events: Iterator[str], release: Callable[[], None]):
        super().__init__(events, media_type="text/event-stream", headers=HEADERS)
        self._events, self._release = events, release

    async def __call__(self, scope, receive, send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            # Also runs when the reader disconnects: closing the generator stops the AI call.
            try:
                self._events.close()
            finally:
                self._release()


def locked_sse(store: Store, article_id: int, events: Callable[[], Iterator[str]]) -> StreamingResponse:
    """Streams events while holding the article, so two writers never interleave."""
    acquire(store, article_id)
    return _Locked(events(), lambda: store.unlock(article_id))


def sse(events: Iterator[str]) -> StreamingResponse:
    """Streams events without holding the article: the endpoint saves nothing, so autosave keeps working."""
    return StreamingResponse(events, media_type="text/event-stream", headers=HEADERS)
