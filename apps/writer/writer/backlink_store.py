"""Backlink history in its own collection, separate from the article Store class."""

from pymongo import ASCENDING, DESCENDING


class BacklinkHistoryStore:
    def __init__(self, store):
        self.records = store.articles.database["writer_backlink_checks"]
        self.records.create_index([("article_id", ASCENDING), ("_id", DESCENDING)])

    @staticmethod
    def _record(doc: dict) -> dict:
        return {
            "id": str(doc["_id"]),
            "sourceUrl": doc["source_url"],
            "publishedUrl": doc["published_url"],
            "status": doc["status"],
            "checkedAt": doc["checked_at"],
            "anchor": doc["anchor"],
            "rel": doc["rel"],
        }

    def add(self, article_id: int, source_url: str, published_url: str, result: dict) -> dict:
        doc = {
            "article_id": article_id,
            "source_url": source_url,
            "published_url": published_url,
            "status": result["status"],
            "checked_at": result["checkedAt"],
            "anchor": result["anchor"],
            "rel": result["rel"],
        }
        inserted = self.records.insert_one(doc)
        doc["_id"] = inserted.inserted_id
        return self._record(doc)

    def list(self, article_id: int) -> list[dict]:
        docs = self.records.find({"article_id": article_id}).sort("_id", DESCENDING)
        return [self._record(doc) for doc in docs]
