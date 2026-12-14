"""Mongo-backed editorial groups; the group document is the approval authority."""

import hashlib
import json
from uuid import uuid4

from pymongo.errors import DuplicateKeyError

from writer.evaluation import assess, recommend
from writer.store import now


def content_hash(value) -> str:
    raw = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class GroupRepository:
    def __init__(self, store):
        self.store = store
        database = store.articles.database
        self.groups = database["writer_writing_groups"]
        self.variants = database["writer_writing_group_variants"]

    def ensure_indexes(self) -> None:
        self.groups.create_index([("batch_id", 1), ("snapshot_id", 1)], unique=True)
        self.variants.create_index([("group_id", 1), ("voice", 1)], unique=True)
        self.variants.create_index("article_id", unique=True)

    def create_group(self, batch_id: str, snapshot: dict) -> str:
        self.store.save_topic_snapshot(snapshot)
        existing = self.groups.find_one({"batch_id": batch_id, "snapshot_id": snapshot["snapshotId"]})
        if existing:
            return existing["_id"]
        group_id, stamp = "grp_" + uuid4().hex, now()
        try:
            self.groups.insert_one({
                "_id": group_id, "batch_id": batch_id, "snapshot_id": snapshot["snapshotId"],
                "selected_article_id": None, "approved_article_id": None, "approved_version_id": None,
                "approved_skips_hash": None, "approved_report_hash": None,
                "approved_by": None, "approved_at": None, "revision": 0,
                "created_at": stamp, "updated_at": stamp,
            })
        except DuplicateKeyError:
            existing = self.groups.find_one({"batch_id": batch_id, "snapshot_id": snapshot["snapshotId"]})
            if not existing:
                raise
            return existing["_id"]
        return group_id

    def create_variant(self, group_id: str, voice: str, user: str, style: dict | None = None) -> int | None:
        group = self.groups.find_one({"_id": group_id})
        if not group:
            return None
        existing = self.variants.find_one({"group_id": group_id, "voice": voice})
        if existing:
            return existing.get("article_id")
        snapshot = self.store.get_topic_snapshot(group["snapshot_id"])
        if not snapshot:
            return None

        source = snapshot.get("sourceSnapshot")
        source_url = snapshot.get("sourceUrl")
        fields = {
            "focus_keyword": snapshot["focusKeyword"],
            "secondary": snapshot.get("secondaryKeywords", []),
            "questions": snapshot.get("questions", []),
            "group_id": 0,
            "intent": snapshot["intent"],
            "intents": snapshot.get("intents") or [snapshot["intent"]],
            "intent_layout": snapshot.get("intentLayout", "blocks"),
            "page_type": snapshot["pageType"],
            "research_mode": False,
            "notes": "",
            "facts": "",
            "source_url": source_url,
            "source_json": json.dumps(source | {"url": source_url}, ensure_ascii=False) if source else None,
            "style": {"tone": voice} | (style or {}),
            "status": "draft",
        }
        article_id = self.store.create_article(fields, user)
        try:
            outline_doc = {
                "evidence": snapshot.get("evidence", []), "outline": snapshot["outline"],
                "chosenTitle": snapshot["chosenTitle"], "brief": snapshot["brief"], "snapshot": snapshot,
            }
            outline_version_id = self.store.add_version(
                article_id, "outline", outline_doc,
                {"ruleSetVersion": "snapshot", "passed": True, "findings": []},
                "ai", "Dàn ý đã chốt cho nhóm", user,
            )
            self.store.update_article(article_id, outline_version_id=outline_version_id, status="draft")
            self.variants.insert_one({
                "group_id": group_id, "voice": voice, "article_id": article_id,
                "status": "pending", "attempt": 0, "checkpoint": None, "error": None,
                "created_at": now(),
            })
            self.groups.update_one({"_id": group_id}, {"$set": {"updated_at": now()}})
            return article_id
        except DuplicateKeyError:
            self.store.delete_article(article_id)
            existing = self.variants.find_one({"group_id": group_id, "voice": voice})
            return existing.get("article_id") if existing else None
        except Exception:
            self.store.delete_article(article_id)
            raise

    def group_id_for_article(self, article_id: int) -> str | None:
        row = self.variants.find_one({"article_id": article_id}, {"group_id": 1})
        return row["group_id"] if row else None

    def group_for_article(self, article_id: int) -> dict | None:
        group_id = self.group_id_for_article(article_id)
        group = self.groups.find_one({"_id": group_id}) if group_id else None
        if group:
            group["snapshot"] = self.store.get_topic_snapshot(group["snapshot_id"])
        return group

    def update_variant_state(self, article_id: int, status: str, *, attempt: int | None = None,
                             checkpoint=None, error: str | None = None) -> None:
        values = {"status": status, "checkpoint": checkpoint, "error": error}
        if attempt is not None:
            values["attempt"] = attempt
        self.variants.update_one({"article_id": article_id}, {"$set": values})

    def _clear_approval(self, group: dict) -> bool:
        article_id = group.get("approved_article_id")
        version_id = group.get("approved_version_id")
        result = self.groups.update_one(
            {"_id": group["_id"], "revision": group["revision"],
             "approved_article_id": article_id, "approved_version_id": version_id},
            {"$set": {
                "approved_article_id": None, "approved_version_id": None,
                "approved_skips_hash": None, "approved_report_hash": None,
                "approved_by": None, "approved_at": None, "updated_at": now(),
            }, "$inc": {"revision": 1}},
        )
        return result.modified_count == 1

    def reconcile_approval(self, group: dict) -> dict:
        article_id = group.get("approved_article_id")
        version_id = group.get("approved_version_id")
        if article_id is None:
            return group
        article = self.store.get_article(article_id)
        version = self.store.get_version(version_id) if version_id is not None else None
        valid = bool(
            group.get("selected_article_id") == article_id
            and article and version and article["draft_version_id"] == version_id
            and article["skips"] is not None and content_hash(article["skips"]) == group.get("approved_skips_hash")
            and content_hash(version.get("report")) == group.get("approved_report_hash")
        )
        if valid:
            return group
        if self._clear_approval(group) and article and article.get("status") == "approved":
            self.store.update_article(article_id, status="draft", approved_version_id=None)
        return self.groups.find_one({"_id": group["_id"]}) or group

    def get_group(self, group_id: str) -> dict | None:
        group = self.groups.find_one({"_id": group_id})
        if not group:
            return None
        group = self.reconcile_approval(group)
        snapshot = self.store.get_topic_snapshot(group["snapshot_id"])
        variants = list(self.variants.find({"group_id": group_id}).sort([("created_at", 1), ("article_id", 1)]))
        output_variants, ranking_rows = [], []
        for order, variant in enumerate(variants):
            article = self.store.get_article(variant["article_id"])
            draft_version_id = article.get("draft_version_id") if article else None
            version = self.store.get_version(draft_version_id) if draft_version_id else None
            eligibility = (
                assess(version["content"], snapshot, version.get("report") or {})
                if version and snapshot else
                {"eligible": False, "reasons": [{"code": "draft_missing", "message": "Chưa có bản thảo để đánh giá."}], "checks": 0, "repeats": 0}
            )
            if article and draft_version_id:
                ranking_rows.append({
                    "articleId": variant["article_id"], "eligible": eligibility["eligible"],
                    "checks": eligibility["checks"], "repeats": eligibility["repeats"], "voiceOrder": order,
                })
            title = None
            if version:
                title = (version["content"].get("draft") or {}).get("title")
            output_variants.append({
                "articleId": variant["article_id"], "voice": variant["voice"], "tone": variant["voice"],
                "status": variant.get("status", "pending"), "attempt": variant.get("attempt", 0),
                "mode": version["content"].get("generationMode") if version else None,
                "checkpoint": variant.get("checkpoint"), "error": variant.get("error"),
                "title": title, "draftVersionId": draft_version_id, "eligibility": eligibility,
            })
        return {
            "id": group["_id"], "batchId": group["batch_id"], "snapshotId": group["snapshot_id"],
            "snapshot": snapshot, "revision": group["revision"],
            "selectedArticleId": group.get("selected_article_id"),
            "approvedArticleId": group.get("approved_article_id"),
            "approvedVersionId": group.get("approved_version_id"),
            "approvedBy": group.get("approved_by"), "approvedAt": group.get("approved_at"),
            "variants": output_variants, "recommendedArticleId": recommend(ranking_rows),
        }

    def list_groups(self) -> list[dict]:
        groups = self.groups.find().sort([("updated_at", -1), ("_id", -1)])
        return [group for row in groups if (group := self.get_group(row["_id"])) is not None]

    def select_article(self, group_id: str, article_id: int, version_id: int,
                       expected_revision: int, confirm_unapprove: bool) -> str:
        group = self.groups.find_one({"_id": group_id})
        if not group:
            return "NOT_FOUND"
        if group["revision"] != expected_revision:
            return "STALE_REVISION"
        variant = self.variants.find_one({"group_id": group_id, "article_id": article_id})
        if not variant:
            return "NOT_MEMBER"
        article = self.store.get_article(article_id)
        if not article or article.get("draft_version_id") != version_id:
            return "STALE_VERSION"
        changed = group.get("selected_article_id") != article_id
        if group.get("approved_article_id") is not None and changed and not confirm_unapprove:
            return "CONFIRM_UNAPPROVE"
        if not changed:
            return "OK"
        result = self.groups.update_one(
            {"_id": group_id, "revision": expected_revision},
            {"$set": {
                "selected_article_id": article_id, "approved_article_id": None, "approved_version_id": None,
                "approved_skips_hash": None, "approved_report_hash": None,
                "approved_by": None, "approved_at": None, "updated_at": now(),
            }, "$inc": {"revision": 1}},
        )
        if result.modified_count != 1:
            return "STALE_REVISION"
        old_approved = group.get("approved_article_id")
        if old_approved is not None:
            self.store.update_article(old_approved, status="draft", approved_version_id=None)
        return "OK"

    def approve_article(self, article_id: int, version_id: int, expected_revision: int,
                        skips_hash: str, report_hash: str, user: str) -> bool:
        group_id = self.group_id_for_article(article_id)
        if not group_id:
            return False
        article = self.store.get_article(article_id)
        version = self.store.get_version(version_id)
        if (not article or article.get("draft_version_id") != version_id
                or content_hash(article.get("skips", [])) != skips_hash
                or not version or content_hash(version.get("report")) != report_hash):
            return False
        stamp = now()
        result = self.groups.update_one(
            {"_id": group_id, "revision": expected_revision, "selected_article_id": article_id,
             "approved_article_id": None},
            {"$set": {
                "approved_article_id": article_id, "approved_version_id": version_id,
                "approved_skips_hash": skips_hash, "approved_report_hash": report_hash,
                "approved_by": user, "approved_at": stamp, "updated_at": stamp,
            }, "$inc": {"revision": 1}},
        )
        return result.modified_count == 1

    def approved_for_export(self, article_id: int, version_id: int, skips: list, report: dict | None) -> bool:
        group_id = self.group_id_for_article(article_id)
        if not group_id:
            return True
        group = self.groups.find_one({"_id": group_id})
        if not group:
            return False
        group = self.reconcile_approval(group)
        return bool(
            group.get("selected_article_id") == article_id
            and group.get("approved_article_id") == article_id
            and group.get("approved_version_id") == version_id
            and group.get("approved_skips_hash") == content_hash(skips)
            and group.get("approved_report_hash") == content_hash(report)
        )

    def commit_variant_draft(self, article_id: int, expected_draft_version_id: int | None,
                            content: dict, report: dict | None, user: str, *, job_output_id: str | None = None,
                            note: str = "AI viết bài", variant_status: str = "done", checkpoint=None) -> int | None:
        """CAS-promote a fenced worker's complete draft; return None when its base went stale."""
        group_id = self.group_id_for_article(article_id)
        article = self.store.articles.find_one({"_id": article_id})
        if not group_id or not article:
            return None
        version = self.store.versions.find_one({"job_output_id": job_output_id}) if job_output_id else None
        if job_output_id and job_output_id in article.get("p6_output_ids", []):
            if version and article.get("draft_version_id") == version["_id"]:
                self.variants.update_one({"group_id": group_id, "article_id": article_id}, {"$set": {
                    "status": variant_status, "checkpoint": checkpoint, "error": None,
                }})
            return version["_id"] if version else None
        if article.get("draft_version_id") != expected_draft_version_id:
            return None
        if version:
            version_id = version["_id"]
        else:
            try:
                version_id = self.store.add_version(
                    article_id, "draft", content, report, "ai", note, user, job_output_id=job_output_id,
                )
            except DuplicateKeyError:
                version = self.store.versions.find_one({"job_output_id": job_output_id}) if job_output_id else None
                if not version:
                    raise
                version_id = version["_id"]
        update = {"$set": {"draft_version_id": version_id, "status": "draft", "approved_version_id": None,
                            "updated_at": now()}}
        if job_output_id:
            update["$addToSet"] = {"p6_output_ids": job_output_id}
        result = self.store.articles.update_one(
            {"_id": article_id, "draft_version_id": expected_draft_version_id},
            update,
        )
        if result.modified_count != 1:
            article = self.store.articles.find_one({"_id": article_id})
            if job_output_id and article and job_output_id in article.get("p6_output_ids", []):
                if version and article.get("draft_version_id") == version_id:
                    self.variants.update_one({"group_id": group_id, "article_id": article_id}, {"$set": {
                        "status": variant_status, "checkpoint": checkpoint, "error": None,
                    }})
                return version_id
            if not version:
                self.store.versions.delete_one({"_id": version_id})
            return None
        self.variants.update_one({"group_id": group_id, "article_id": article_id}, {"$set": {
            "status": variant_status, "checkpoint": checkpoint, "error": None,
        }})
        group = self.groups.find_one({"_id": group_id, "approved_article_id": article_id})
        if group:
            self._clear_approval(group)
        return version_id
