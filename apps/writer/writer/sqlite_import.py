"""One-time import of the old SQLite database (writer.db) into MongoDB. IDs are kept."""
import json
import sqlite3
from pathlib import Path

from writer.store import ARTICLE_DEFAULTS, Store

# Table -> (collection attribute of Store, column used as _id).
TABLES = {
    "articles": ("articles", "id"),
    "versions": ("versions", "id"),
    "topic_snapshots": ("snapshots", "snapshot_id"),
    "ai_calls": ("ai_calls", "id"),
}


def _document(table: str, row: dict) -> dict:
    # Columns named *_json become real values; source_json stays a string, as the services use it.
    for column in [c for c in row if c.endswith("_json") and c != "source_json"]:
        raw = row.pop(column)
        row[column.removesuffix("_json")] = None if raw is None else json.loads(raw)
    if table == "articles":
        if row["page_type"] == "research":
            row["page_type"], row["research_mode"] = "blog", True
        row = ARTICLE_DEFAULTS | row
        row["research_mode"] = bool(row["research_mode"])
    return row


def import_sqlite(path: str, db) -> dict[str, int]:
    store = Store(db)
    if any(c.find_one() for c in (store.articles, store.versions, store.snapshots)):
        raise ValueError("MongoDB đã có dữ liệu của writer; không ghi đè")
    source = sqlite3.connect(f"{Path(path).resolve().as_uri()}?mode=ro", uri=True)
    source.row_factory = sqlite3.Row
    counts = {}
    try:
        present = {r["name"] for r in source.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        for table, (attribute, key) in TABLES.items():
            rows = [dict(r) for r in source.execute(f"SELECT * FROM {table}")] if table in present else []
            documents = []
            for row in rows:
                identifier = row.pop(key)
                documents.append(_document(table, row) | {"_id": identifier})
            collection = getattr(store, attribute)
            if documents:
                # AI calls may already be there from a run before the import; they are only a log.
                if table == "ai_calls":
                    collection.delete_many({})
                collection.insert_many(documents)
                if key == "id":
                    store.counters.update_one({"_id": table}, {"$max": {"value": max(d["_id"] for d in documents)}}, upsert=True)
            counts[table] = len(documents)
    finally:
        source.close()
    return counts
