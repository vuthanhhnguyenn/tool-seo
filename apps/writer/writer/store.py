import json
import threading
import time
from datetime import datetime, timedelta, timezone

from pymongo import DESCENDING, MongoClient, ReturnDocument

from writer.encyclopedia import without_encyclopedia
from writer.line_breaks import with_real_breaks

# An AI job signs every 20 seconds; this long without a sign means that its server is gone.
RUN_SILENT = timedelta(seconds=90)

# A new article holds these until something sets them.
ARTICLE_DEFAULTS = {
    "focus_keyword": None, "secondary": [], "questions": [], "group_id": None, "intent": "commercial",
    "intents": [], "intent_layout": "blocks", "page_type": "blog", "source_url": None, "source_json": None,
    "research_mode": False, "notes": "", "facts": "", "research": None, "competitor_run_id": None,
    "product_ids": None,
    "status": "new", "outline_version_id": None, "draft_version_id": None, "approved_version_id": None,
    "outline_approval_version_id": None,
    "idea_links": None, "skips": [], "images": [], "style": {}, "run_error": None,
}


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _plain(value):
    """A JSON-shaped copy: keys become strings and the caller's objects are not kept."""
    return json.loads(json.dumps(value, ensure_ascii=False))


def _fields(fields: dict) -> dict:
    unknown = set(fields) - set(ARTICLE_DEFAULTS)
    if unknown:
        raise ValueError(f"Unknown article field: {', '.join(sorted(unknown))}")
    return _plain(fields)


def _row(doc: dict) -> dict:
    return {"id": doc["_id"]} | {k: v for k, v in doc.items() if k != "_id"}


def _article(doc: dict) -> dict:
    data = ARTICLE_DEFAULTS | _row(doc)
    data.pop("run_alive_at", None)
    data = _plain(data)
    data["research_mode"] = bool(data["research_mode"])
    data["source"] = json.loads(data["source_json"]) if data["source_json"] else None
    # An article made before several intents existed has an empty list: its one intent.
    if not data["intents"]:
        data["intents"] = [data["intent"]]
    return data


class Store:
    def __init__(self, db):
        self.articles = db["writer_articles"]
        self.versions = db["writer_versions"]
        self.snapshots = db["writer_topic_snapshots"]
        self.ai_calls = db["writer_ai_calls"]
        self.standalone_images = db["writer_standalone_images"]
        self.image_files = db["writer_image_files"]
        self.image_cancels = db["writer_image_cancels"]
        self.counters = db["writer_counters"]
        self.product_notes = db["writer_product_notes"]
        self.clear_keywords = db["writer_clear_keywords"]
        self.templates = db["writer_templates"]
        self._busy: set[int] = set()
        self.runs: dict = {}  # the last AI job of each article, see sse.py
        self._guard = threading.Lock()
        self.versions.create_index("article_id")
        self.versions.create_index("job_output_id", unique=True, sparse=True)
        self.articles.create_index([("updated_at", DESCENDING)])
        self.articles.create_index("run_alive_at", sparse=True)
        self.standalone_images.create_index([("created_at", DESCENDING)])

    def add_standalone_image(self, image_id: str, prompt: str, mime: str, model: str | None) -> dict:
        doc = {"_id": image_id, "prompt": prompt, "mime": mime, "model": model, "created_at": now()}
        self.standalone_images.insert_one(doc)
        return {"id": image_id, "prompt": prompt, "mime": mime, "model": model, "createdAt": doc["created_at"]}

    def save_image_file(self, name: str, article_id: int | None, data: bytes) -> None:
        """WebP copy of a picture: the server's own disk is emptied at every deploy."""
        self.image_files.replace_one({"_id": name}, {"article_id": article_id, "data": data}, upsert=True)

    def image_file(self, name: str) -> bytes | None:
        doc = self.image_files.find_one({"_id": name})
        return bytes(doc["data"]) if doc else None

    def list_standalone_images(self, limit: int = 50) -> list[dict]:
        docs = self.standalone_images.find().sort("created_at", DESCENDING).limit(limit)
        return [{
            "id": doc["_id"], "prompt": doc["prompt"], "mime": doc["mime"],
            "model": doc.get("model"), "createdAt": doc["created_at"],
        } for doc in docs]

    def list_standalone_images_page(self, limit: int, offset: int, q: str | None = None) -> tuple[list[dict], int]:
        wanted = (q or "").strip().casefold()
        if wanted:
            docs = [
                doc for doc in self.standalone_images.find(
                    {}, {"_id": 1, "prompt": 1, "mime": 1, "model": 1, "created_at": 1},
                ).sort("created_at", DESCENDING)
                if wanted in str(doc.get("prompt", "")).casefold()
            ]
            total = len(docs)
            docs = docs[offset:offset + limit]
        else:
            total = self.standalone_images.count_documents({})
            docs = self.standalone_images.find().sort("created_at", DESCENDING).skip(offset).limit(limit)
        items = [{
            "id": doc["_id"], "prompt": doc["prompt"], "mime": doc["mime"],
            "model": doc.get("model"), "createdAt": doc["created_at"],
        } for doc in docs]
        return items, total

    def get_standalone_image(self, image_id: str) -> dict | None:
        doc = self.standalone_images.find_one({"_id": image_id})
        if not doc:
            return None
        return {"id": doc["_id"], "prompt": doc["prompt"], "mime": doc["mime"],
                "model": doc.get("model"), "createdAt": doc["created_at"]}

    @classmethod
    def connect(cls, uri: str, name: str) -> "Store":
        if not uri:
            raise ValueError("Thiếu MONGODB_URI trong .env của apps/writer")
        return cls(MongoClient(uri)[name])

    def list_product_notes(self) -> list[dict]:
        return [_row(doc) for doc in self.product_notes.find().sort("updated_at", DESCENDING)]

    def save_product_note(self, key: str, fields: dict, user: str) -> dict:
        doc = {**_plain(fields), "updated_by": user, "updated_at": now()}
        self.product_notes.replace_one({"_id": key}, doc, upsert=True)
        return {"id": key, **doc}

    def delete_product_note(self, key: str) -> bool:
        return self.product_notes.delete_one({"_id": key}).deleted_count == 1

    def list_templates(self, kind: str) -> list[dict]:
        """Khung bài ("frame") hoặc phiếu sản phẩm ("sheet") người dùng đã sửa hay thêm."""
        return [{**doc["fields"], "id": doc["key"]} for doc in self.templates.find({"kind": kind}).sort("created_at", 1)]

    def save_template(self, kind: str, key: str, fields: dict, user: str) -> None:
        self.templates.update_one({"_id": f"{kind}:{key}"}, {
            "$set": {"kind": kind, "key": key, "fields": _plain(fields), "updated_by": user, "updated_at": now()},
            "$setOnInsert": {"created_at": now()}}, upsert=True)

    def delete_template(self, kind: str, key: str) -> bool:
        return self.templates.delete_one({"_id": f"{kind}:{key}"}).deleted_count == 1

    def is_clear_keyword(self, keyword: str) -> bool:
        """AI đã đọc từ khóa này gần đây và không có gì phải hỏi."""
        doc = self.clear_keywords.find_one({"_id": " ".join(keyword.casefold().split())})
        return bool(doc) and doc["at"] > (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()

    def mark_clear_keyword(self, keyword: str) -> None:
        self.clear_keywords.replace_one({"_id": " ".join(keyword.casefold().split())}, {"at": now()}, upsert=True)

    def _next_id(self, name: str) -> int:
        return self.counters.find_one_and_update(
            {"_id": name}, {"$inc": {"value": 1}}, upsert=True, return_document=ReturnDocument.AFTER,
        )["value"]

    def create_article(self, fields: dict, user: str) -> int:
        stamp = now()
        doc = ARTICLE_DEFAULTS | _fields(fields) | {"created_by": user, "created_at": stamp, "updated_at": stamp}
        doc["_id"] = self._next_id("articles")
        self.articles.insert_one(doc)
        return doc["_id"]

    def get_article(self, article_id: int) -> dict | None:
        doc = self.articles.find_one({"_id": article_id})
        return _article(doc) if doc else None

    def list_articles(self, q: str | None, status: str | None) -> list[dict]:
        docs = self.articles.find({"status": status} if status else {}).sort([("updated_at", DESCENDING), ("_id", DESCENDING)])
        # A MongoDB regex does not fold Vietnamese letters reliably, so the filter is done here.
        wanted = (q or "").strip().casefold()
        return [a for a in map(_article, docs) if not wanted or wanted in a["focus_keyword"].casefold()]

    def list_articles_page(self, q: str | None, status: str | None, limit: int, offset: int) -> tuple[list[dict], int]:
        query = {"status": status} if status else {}
        sort = [("updated_at", DESCENDING), ("_id", DESCENDING)]
        wanted = (q or "").strip().casefold()
        if not wanted:
            total = self.articles.count_documents(query)
            docs = self.articles.find(query).sort(sort).skip(offset).limit(limit)
            return list(map(_article, docs)), total

        docs = list(self.articles.find(
            query,
            {"_id": 1, "focus_keyword": 1, "draft_version_id": 1, "outline_version_id": 1},
        ).sort(sort))
        version_ids = list({
            version_id
            for doc in docs
            for version_id in (doc.get("draft_version_id"), doc.get("outline_version_id"))
            if version_id
        })
        titles: dict[int, str] = {}
        if version_ids:
            for version in self.versions.find({"_id": {"$in": version_ids}}, {"_id": 1, "content": 1}):
                content = version.get("content") or {}
                draft = content.get("draft") or {}
                outline = content.get("outline") or {}
                if draft.get("title"):
                    titles[version["_id"]] = str(draft["title"])
                else:
                    outline_titles = outline.get("titles") or []
                    chosen = outline.get("chosenTitle", 0)
                    if isinstance(chosen, int) and 0 <= chosen < len(outline_titles):
                        titles[version["_id"]] = str(outline_titles[chosen])
        matches = []
        for doc in docs:
            title = titles.get(doc.get("draft_version_id")) or titles.get(doc.get("outline_version_id"), "")
            if wanted in str(doc.get("focus_keyword", "")).casefold() or wanted in title.casefold():
                matches.append(doc["_id"])
        selected_ids = matches[offset:offset + limit]
        if not selected_ids:
            return [], len(matches)
        by_id = {doc["_id"]: _article(doc) for doc in self.articles.find({"_id": {"$in": selected_ids}})}
        return [by_id[article_id] for article_id in selected_ids if article_id in by_id], len(matches)

    def update_article(self, article_id: int, **fields) -> None:
        self.articles.update_one({"_id": article_id}, {"$set": _fields(fields) | {"updated_at": now()}})

    def set_generated_image(self, article_id: int, index: int, draft_version_id: int, shot: str,
                            image_id: str, model: str | None, pending: bool = True,
                            change: str | None = None, versions: list[dict] | None = None) -> bool:
        prefix = f"images.{index}"
        values = {f"{prefix}.generatedImageId": image_id, "updated_at": now()}
        if model:
            values[f"{prefix}.generatedModel"] = model
        removed = {f"{prefix}.referenceUrl": "", f"{prefix}.publishedUrl": "", f"{prefix}.publishedWidth": "",
                   f"{prefix}.publishedHeight": "", f"{prefix}.credit": ""}
        if versions:
            values[f"{prefix}.versions"] = _plain(versions)
        if change:
            values[f"{prefix}.change"] = change
        else:
            removed[f"{prefix}.change"] = ""
        if not model:
            removed[f"{prefix}.generatedModel"] = ""
        if pending:
            values[f"{prefix}.pending"] = True
        else:
            removed[f"{prefix}.pending"] = ""
        result = self.articles.update_one(
            {"_id": article_id, "draft_version_id": draft_version_id, f"{prefix}.shot": shot},
            {"$set": values, "$unset": removed},
        )
        return result.matched_count == 1

    def cancel_image_request(self, request_id: str) -> None:
        """Remembered in the database, because the thread that is waiting for the picture is another one."""
        self.image_cancels.delete_many({"at": {"$lt": time.time() - 3600}})
        self.image_cancels.replace_one({"_id": request_id}, {"at": time.time()}, upsert=True)

    def image_request_cancelled(self, request_id: str) -> bool:
        return self.image_cancels.find_one({"_id": request_id}) is not None

    def replace_images(self, article_id: int, before: list[dict], after: list[dict]) -> bool:
        """Saves the list only while it is still the one that was read, so a job finishing meanwhile is kept."""
        result = self.articles.update_one(
            {"_id": article_id, "images": before}, {"$set": {"images": _plain(after), "updated_at": now()}})
        return result.matched_count == 1

    def mark_run(self, article_id: int, alive: bool) -> None:
        """Sign of life of the article's AI job. Left behind when the server dies under the job."""
        change = {"$set": {"run_alive_at": now()}} if alive else {"$unset": {"run_alive_at": ""}}
        self.articles.update_one({"_id": article_id}, change)

    def set_run_error(self, article_id: int, message: str | None) -> None:
        """Kept beside the article, so a page opened later still says why the AI stopped."""
        self.articles.update_one({"_id": article_id}, {"$set": {"run_error": message}})

    def cut_off_runs(self) -> list[int]:
        """Articles whose AI job died with its server and that nobody has changed since."""
        silent = (datetime.now(timezone.utc) - RUN_SILENT).isoformat()
        docs = self.articles.find({"run_alive_at": {"$lt": silent}}, {"run_alive_at": 1, "updated_at": 1})
        # The job itself may have saved a step just after its last sign.
        return [doc["_id"] for doc in docs
                if datetime.fromisoformat(doc["updated_at"]) <= datetime.fromisoformat(doc["run_alive_at"]) + RUN_SILENT]

    def delete_article(self, article_id: int) -> None:
        self.articles.delete_one({"_id": article_id})
        self.versions.delete_many({"article_id": article_id})
        self.image_files.delete_many({"article_id": article_id})

    def add_version(self, article_id: int, kind: str, content: dict, report: dict | None, author: str, note: str,
                    user: str, job_output_id: str | None = None) -> int:
        if not self.articles.find_one({"_id": article_id}, {"_id": 1}):
            raise ValueError(f"Bài {article_id} không tồn tại")
        frozen_content = _plain(with_real_breaks(content) if kind == "draft" else content)
        version_id = self._next_id("versions")
        snapshot = frozen_content.get("snapshot")
        if kind == "outline" and isinstance(snapshot, dict) and snapshot.get("outlineVersionId") is None:
            snapshot["outlineVersionId"] = version_id
        version = {
            "_id": version_id, "article_id": article_id, "kind": kind, "content": frozen_content,
            "report": _plain(report), "author": author, "note": note, "created_by": user, "created_at": now(),
        }
        if job_output_id:
            version["job_output_id"] = job_output_id
        self.versions.insert_one(version)
        return version_id

    def get_version(self, version_id: int) -> dict | None:
        doc = self.versions.find_one({"_id": version_id})
        if not doc:
            return None
        row = _row(doc)
        # Articles saved before the check above and the rule on Wikipedia existed are put right on the way out.
        content = with_real_breaks(row["content"]) if row["kind"] == "draft" else row["content"]
        return row | {"content": without_encyclopedia(content)}

    def save_topic_snapshot(self, snapshot: dict) -> dict:
        snapshot_id, digest = snapshot["snapshotId"], snapshot["digest"]
        # The first content saved under an ID wins; $setOnInsert keeps that true across machines.
        doc = self.snapshots.find_one_and_update(
            {"_id": snapshot_id},
            {"$setOnInsert": {"digest": digest, "content": _plain(snapshot), "created_at": now()}},
            upsert=True, return_document=ReturnDocument.AFTER,
        )
        if doc["digest"] != digest:
            raise ValueError("Snapshot ID đã thuộc nội dung khác")
        return doc["content"]

    def get_topic_snapshot(self, snapshot_id: str) -> dict | None:
        doc = self.snapshots.find_one({"_id": snapshot_id})
        return doc["content"] if doc else None

    def enable_live_topic_snapshot(self, snapshot_id: str) -> None:
        result = self.snapshots.update_one({"_id": snapshot_id}, {"$set": {"live_ready": True}})
        if result.matched_count != 1:
            raise ValueError("Snapshot chưa được lưu")

    def get_live_topic_snapshot(self, snapshot_id: str) -> dict | None:
        doc = self.snapshots.find_one({"_id": snapshot_id, "live_ready": True})
        return doc["content"] if doc else None

    def set_report(self, version_id: int, report: dict) -> None:
        self.versions.update_one({"_id": version_id}, {"$set": {"report": _plain(report)}})

    def set_content_field(self, version_id: int, key: str, value) -> None:
        """Sets one top-level field of a saved version's content in place; it does not create a version."""
        self.versions.update_one({"_id": version_id}, {"$set": {f"content.{key}": _plain(value)}})

    def list_versions(self, article_id: int) -> list[dict]:
        docs = self.versions.find({"article_id": article_id}, {"content": 0, "report": 0}).sort("_id", DESCENDING)
        return [_row(d) for d in docs]

    def log_call(self, task: str, model: str, prompt_version: str, input_tokens: int | None, output_tokens: int | None,
                 cache_read: int | None, cache_write: int | None, ok: bool, error: str | None,
                 duration_ms: int | None = None) -> None:
        self.ai_calls.insert_one({
            "_id": self._next_id("ai_calls"), "task": task, "model": model, "prompt_version": prompt_version,
            "input_tokens": input_tokens, "output_tokens": output_tokens, "cache_read_tokens": cache_read,
            "cache_write_tokens": cache_write, "duration_ms": duration_ms, "ok": int(ok), "error": error,
            "created_at": now(),
        })

    def calls(self) -> list[dict]:
        return [_row(d) for d in self.ai_calls.find().sort("_id", 1)]

    def try_lock(self, article_id: int) -> bool:
        """One AI job per article at a time (double click, two tabs)."""
        with self._guard:
            if article_id in self._busy:
                return False
            self._busy.add(article_id)
            return True

    def unlock(self, article_id: int) -> None:
        with self._guard:
            self._busy.discard(article_id)
