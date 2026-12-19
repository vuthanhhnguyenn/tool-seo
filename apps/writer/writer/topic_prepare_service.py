"""Durable, single-call live preparation of a batch topic outline."""

import hashlib
import json
import time
import uuid

from fastapi import HTTPException
from pydantic import ValidationError

from writer.errors import ApiError
from writer.models import Outline
from writer.outline_service import OutlineService, blocking, fill_semantic, drop_faq_sections
from writer.prompts import load_prompt
from writer.research_service import build_topic_snapshot, validate_topic_snapshot
from writer.store import now

MAX_PROMPT_BYTES = 200_000
MAX_OUTLINE_SECTIONS = 12
MAX_FAQ_ITEMS = 8


class NotDispatched(Exception):
    pass


class TopicPrepareService:
    def __init__(self, store, be, llm, settings):
        self.store, self.be, self.llm, self.settings = store, be, llm, settings
        self.attempts = store.snapshots.database["writer_topic_prepare_attempts"]
        self.attempts.create_index([("job_id", 1), ("attempt", 1)], unique=True)

    @staticmethod
    def _hash(body):
        content = {key: value for key, value in body.items() if key != "leaseToken"}
        return hashlib.sha256(json.dumps(content, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()

    def read(self, job_id, attempt, lease):
        row = self.attempts.find_one({"job_id": job_id, "attempt": attempt})
        if not row or row.get("lease_hash") != hashlib.sha256(lease.encode()).hexdigest():
            raise HTTPException(404, "Attempt not found")
        if row["state"] == "pending":
            raise HTTPException(409, "Attempt is pending")
        if row["state"] == "unknown":
            raise HTTPException(409, "Provider outcome is unknown")
        return row["response"]

    def prepare(self, body):
        payload_hash = self._hash(body)
        lease_hash = hashlib.sha256(body["leaseToken"].encode()).hexdigest()
        key = {"job_id": body["jobId"], "attempt": body["attempt"]}
        existing = self.attempts.find_one(key)
        if existing:
            if existing["payload_hash"] != payload_hash or existing["lease_hash"] != lease_hash:
                raise HTTPException(409, "Attempt payload conflict")
            if existing["state"] == "pending":
                raise HTTPException(409, "Attempt is pending")
            if existing["state"] == "unknown":
                raise HTTPException(409, "Provider outcome is unknown")
            return existing["response"]
        self.attempts.insert_one(key | {
            "payload_hash": payload_hash, "lease_hash": lease_hash,
            "state": "pending", "created_at": now(),
        })
        try:
            response = self._prepare_once(body)
        except NotDispatched as error:
            response = {"status": "needs_review", "outputId": str(uuid.uuid4()),
                        "usage": {"model": body["grant"]["model"], "inputTokens": 0, "outputTokens": 0,
                                  "cacheReadTokens": 0, "cacheWriteTokens": 0, "promptVersion": "", "durationMs": 0},
                        "reason": f"NOT_DISPATCHED:{error}"}
            self.attempts.update_one(key, {"$set": {"state": "complete", "response": response, "updated_at": now()}})
            return response
        except Exception:
            self.attempts.update_one(key, {"$set": {"state": "unknown", "updated_at": now()}})
            raise HTTPException(502, "Provider outcome unknown; use read-only attempt lookup") from None
        self.attempts.update_one(key, {"$set": {"state": "complete", "response": response, "updated_at": now()}})
        return response

    def _build_request(self, body, grant):
        """Everything needed before the provider is called."""
        topic = {"focusKeyword": body["keyword"], "notes": body["notes"], "researchMode": False}
        outline_service = OutlineService(self.store, self.be, self.llm, self.settings.knowledge_dir, self.settings)
        article = outline_service._topic_article(topic)
        brief, facts, catalog_text, cached, competitor_insights, evidence = outline_service._context(article, [])
        question = "\n\n".join(filter(None, [outline_service._question(article, brief, competitor_insights),
                                                outline_service._evidence_packet(evidence)]))
        schema = Outline.model_json_schema(by_alias=True)
        request, prompt_version = self.llm.live_request(
            "outline", load_prompt("planner", task="outline"), cached, question, grant["outputTokenLimit"],
        )
        request["tools"] = [{"name": "tra_ket_qua", "description": "Return outline JSON", "input_schema": schema}]
        request["tool_choice"] = {"type": "tool", "name": "tra_ket_qua"}
        # UTF-8 bytes are a conservative token upper bound for the full serialized request.
        request_bytes = json.dumps(request, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if len(request_bytes) > MAX_PROMPT_BYTES or len(request_bytes) > grant["inputTokenLimit"]:
            raise NotDispatched("INPUT_LIMIT_EXCEEDED")
        if request.get("max_tokens", 0) != grant["outputTokenLimit"]:
            raise NotDispatched("OUTPUT_LIMIT_MISMATCH")
        return outline_service, article, brief, facts, catalog_text, evidence, request, prompt_version

    def _prepare_once(self, body):
        grant = body["grant"]
        expected_model = self.llm.model_for("outline")
        if (not self.settings.writing_batch_live_enabled or not self.settings.opencode_api_key
                or not self.settings.writing_batch_provider_id
                or grant["provider"] != self.settings.writing_batch_provider_id
                or grant["model"] != expected_model):
            raise NotDispatched("INVALID_GRANT")
        # Anything failing before the provider call is not dispatched, never an unknown outcome.
        try:
            outline_service, article, brief, facts, catalog_text, evidence, request, prompt_version = self._build_request(body, grant)
        except NotDispatched:
            raise
        except Exception:
            raise NotDispatched("PREPARATION_ERROR") from None
        started = time.monotonic()
        result = self.llm.live_call(request)
        usage_raw = result.get("usage") or {}
        actual_model = result.get("model")
        tool_input = result.get("toolInput")
        usage = {
            "model": actual_model or expected_model,
            "inputTokens": usage_raw.get("inputTokens"), "outputTokens": usage_raw.get("outputTokens"),
            "cacheReadTokens": usage_raw.get("cacheReadTokens", 0), "cacheWriteTokens": usage_raw.get("cacheWriteTokens", 0),
            "promptVersion": prompt_version, "durationMs": result.get("durationMs", round((time.monotonic()-started)*1000)),
        }
        counts = [usage.get("inputTokens"), usage.get("outputTokens"), usage.get("cacheReadTokens"), usage.get("cacheWriteTokens")]
        if actual_model != grant["model"]:
            reason = "MODEL_MISMATCH"
        elif result.get("stopReason") not in ("end_turn", "stop_sequence") and not (
            result.get("stopReason") == "tool_use" and isinstance(tool_input, dict)
        ):
            reason = "INCOMPLETE_RESPONSE"
        elif any(not isinstance(count, int) or isinstance(count, bool) or count < 0 for count in counts):
            reason = "INVALID_USAGE"
        elif (usage["inputTokens"] > grant["inputTokenLimit"] or usage["outputTokens"] > grant["outputTokenLimit"]
              or usage["cacheReadTokens"] + usage["cacheWriteTokens"] > grant["inputTokenLimit"]):
            reason = "TOKEN_LIMIT_EXCEEDED"
        else:
            reason = None
        if reason:
            return {"status": "needs_review", "outputId": str(uuid.uuid4()), "usage": usage, "reason": reason}
        raw = tool_input
        if not isinstance(raw, dict):
            try:
                raw = json.loads(result.get("text", ""))
            except (TypeError, ValueError):
                raw = None
        try:
            outline = Outline.model_validate(raw)
            if len(outline.sections) > MAX_OUTLINE_SECTIONS or len(outline.faq) > MAX_FAQ_ITEMS:
                reason = "OUTLINE_LIMIT_EXCEEDED"
                return {"status": "needs_review", "outputId": str(uuid.uuid4()), "usage": usage, "reason": reason}
            drop_faq_sections(outline)
            fill_semantic(brief, outline)
            doc = outline_service._doc(article, outline, brief, 0, evidence)
            report = outline_service._check(article, doc, facts, catalog_text)
            if not outline.sections:
                reason = "EMPTY_OUTLINE"
            elif blocking(report):
                reason = "BLOCKING_RULES"
            elif not report.get("passed"):
                reason = "CHECK_FAILED"
            if not reason:
                targets = outline_service._plan_outline_links(article, doc)
                snapshot = build_topic_snapshot(article, doc, evidence, targets)
                snapshot = self.store.save_topic_snapshot(validate_topic_snapshot(snapshot))
                self.store.enable_live_topic_snapshot(snapshot["snapshotId"])
                return {"status": "prepared", "outputId": str(uuid.uuid4()), "snapshot": snapshot, "usage": usage}
        except Exception:
            reason = "INVALID_OUTLINE"
        return {"status": "needs_review", "outputId": str(uuid.uuid4()), "usage": usage, "reason": reason}
