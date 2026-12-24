"""Who has which article open, and which articles the AI is working on. Kept in memory: a page reports every few seconds."""
import threading
import time

from pydantic import Field

from writer.models import Camel
from writer.store import Store

GONE_AFTER_SECONDS = 35
LOGIN_OFF = "local@seo-tool"  # the web sends this for everybody while login is turned off


class Visit(Camel):
    visitor: str = Field(min_length=8, max_length=64)
    name: str = Field(min_length=1, max_length=40)
    article_id: int | None = None
    # This page started the AI job going on in its article.
    writing: bool = False


class Presence:
    def __init__(self, clock=time.monotonic):
        self._clock, self._guard = clock, threading.Lock()
        self._visits: dict[str, tuple[float, Visit]] = {}

    def report(self, visit: Visit, user: str, store: Store) -> dict:
        if user != LOGIN_OFF:
            visit = visit.model_copy(update={"name": user})
        now = self._clock()
        with self._guard:
            self._visits = {key: kept for key, kept in self._visits.items() if now - kept[0] < GONE_AFTER_SECONDS}
            if visit.article_id is None:
                self._visits.pop(visit.visitor, None)
            else:
                self._visits[visit.visitor] = (now, visit)
            others = [kept for key, (_, kept) in self._visits.items() if key != visit.visitor]
        return {
            "people": [{"name": o.name, "articleId": o.article_id, "writing": o.writing} for o in others],
            "runs": [
                {"articleId": article_id, "message": run.message, "seconds": run.seconds}
                for article_id, run in list(store.runs.items()) if not run.finished
            ],
            "cutOff": store.cut_off_runs(),
        }
