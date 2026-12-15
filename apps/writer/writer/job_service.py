"""Private, durable P6.3 section outputs. Mock mode never calls an LLM or another service."""

import hashlib
import hmac
import json
import logging
import re
from uuid import uuid4

from pymongo.errors import DuplicateKeyError

from writer.autofix import auto_fixed
from writer.errors import ApiError
from writer.voice_cleanup import clean_voice
from writer.group_repository import GroupRepository
from writer.parts import INTRO, Part, assemble, clean_text, heading_of, make_part, other_headings, parts_of
from writer.prompts import load_prompt
from writer.research_service import validate_topic_snapshot
from writer.store import now
from writer.refine import apply_edits
from writer.models import ReviewEdits


MOCK_USAGE = {"mode": "mock", "inputTokens": 0, "outputTokens": 0, "cost": 0, "currency": "USD"}


def _digest(value: dict) -> str:
    raw = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _token_hash(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


class WritingJobService:
    def __init__(self, store, groups: GroupRepository, settings=None, be=None, llm=None):
        self.store, self.groups = store, groups
        self.settings, self.be, self.llm = settings, be, llm
        self.outputs = store.articles.database["writer_internal_job_outputs"]

    def ensure_indexes(self) -> None:
        self.outputs.create_index([("job_id", 1), ("attempt", 1)], unique=True)
        self.outputs.create_index([("article_id", 1), ("status", 1)])

    def health(self) -> dict:
        result = {"mode": "mock", "ready": True}
        if not self.settings or not self.settings.writing_batch_live_enabled:
            return result
        if not self.settings.opencode_api_key.strip() or not self.settings.writing_batch_provider_id.strip():
            return result
        if (not callable(getattr(self.llm, "live_request", None))
                or not callable(getattr(self.llm, "live_call", None))
                or not callable(getattr(self.llm, "model_for", None))):
            return result
        try:
            section_model = self.llm.model_for("section")
            intro_model = self.llm.model_for("intro")
            faq_model = self.llm.model_for("faq")
            refine_model = self.llm.model_for("refine")
            outline_model = self.llm.model_for("outline")
        except Exception:
            return result
        if not section_model or len({section_model, intro_model, faq_model, refine_model, outline_model}) != 1:
            return result
        return result | {"liveReady": True, "liveModel": section_model,
                         "liveProvider": self.settings.writing_batch_provider_id}

    def live_snapshot(self, snapshot_id: str) -> dict:
        raw = self.store.get_live_topic_snapshot(snapshot_id)
        if raw is None:
            raise ApiError(404, "SNAPSHOT_NOT_FOUND", "Không có snapshot đã đóng băng từ dàn ý được duyệt")
        try:
            return validate_topic_snapshot(raw)
        except (ValueError, TypeError) as error:
            raise ApiError(409, "INVALID_SNAPSHOT", str(error)) from None

    def _article(self, snapshot_id: str, article_id: int | None, expected_version_id: int | None,
                 *, live: bool = False):
        if article_id is None:
            group_ids = [row["_id"] for row in self.groups.groups.find({"snapshot_id": snapshot_id}, {"_id": 1})]
            variants = list(self.groups.variants.find({"group_id": {"$in": group_ids}}, {"article_id": 1}))
            ids = [row["article_id"] for row in variants]
            candidates = list(self.store.articles.find({"_id": {"$in": ids}}))
            candidates = [row for row in candidates if row.get("draft_version_id") == expected_version_id]
            if len(candidates) != 1:
                raise ApiError(409, "ARTICLE_REQUIRED", "Cần articleId khi snapshot có nhiều bản viết")
            article_id = candidates[0]["_id"]

        article = self.store.get_article(article_id)
        group = self.groups.group_for_article(article_id)
        snapshot = (self.store.get_live_topic_snapshot(snapshot_id) if live
                    else self.store.get_topic_snapshot(snapshot_id))
        if not article or not group or group.get("snapshot_id") != snapshot_id or not snapshot:
            raise ApiError(404, "JOB_TARGET_NOT_FOUND", "Không có bản viết thuộc snapshot này")
        if article.get("draft_version_id") != expected_version_id:
            raise ApiError(409, "STALE_VERSION", "Bản viết đã đổi, hãy xếp lại mục với phiên bản mới")
        if article.get("status") == "approved" or group.get("approved_article_id") == article_id:
            raise ApiError(409, "ARTICLE_APPROVED", "Bài đã duyệt; không thể ghi kết quả batch")
        return article, group, snapshot

    @staticmethod
    def _section(snapshot: dict, section_id: str) -> tuple[int, str]:
        if section_id == "intro":
            return INTRO, "Mở bài"
        for index, section in enumerate(snapshot.get("sections") or []):
            if section.get("sectionId") == section_id:
                return index, section["heading"]
        raise ApiError(409, "SECTION_NOT_FOUND", "sectionId không có trong snapshot")

    @staticmethod
    def _stage_response(row: dict) -> dict:
        usage = row.get("usage")
        if row.get("mode", "mock") == "live":
            if not isinstance(usage, dict):
                raise WritingJobService._usage_unknown()
        else:
            usage = usage or MOCK_USAGE
        return {"status": "staged", "outputId": row["_id"], "mode": row.get("mode", "mock"),
                "usage": dict(usage)}

    @staticmethod
    def _rejected_response(row: dict) -> dict:
        return {"status": "rejected", "outputId": row["_id"], "mode": "live",
                "usage": dict(row["usage"]), "reason": row["reason"]}

    @staticmethod
    def _usage_unknown() -> ApiError:
        return ApiError(409, "JOB_USAGE_UNKNOWN", "Kết quả provider chưa được xác nhận; không gửi lại job này")

    @staticmethod
    def _not_dispatched(message: str) -> ApiError:
        return ApiError(422, "JOB_NOT_DISPATCHED", message)

    def _replay(self, row: dict, payload_hash: str) -> dict:
        if row["payload_hash"] != payload_hash:
            raise ApiError(409, "JOB_PAYLOAD_CONFLICT", "jobId/attempt đã dùng cho payload khác")
        if row.get("status") in ("running", "unknown"):
            raise self._usage_unknown()
        if row.get("status") == "rejected":
            return self._rejected_response(row)
        if row.get("status") in ("staged", "committed") or row.get("mode", "mock") == "mock":
            return self._stage_response(row)
        raise self._usage_unknown()

    def stage(self, body: dict) -> dict:
        payload_hash = _digest(body)
        key = {"job_id": body["jobId"], "attempt": body["attempt"]}
        existing = self.outputs.find_one(key)
        if existing:
            return self._replay(existing, payload_hash)
        if body.get("mode") == "live":
            return self._stage_live(body, payload_hash, key)
        return self._stage_mock(body, payload_hash, key)

    def _stage_mock(self, body: dict, payload_hash: str, key: dict) -> dict:
        article, _group, snapshot = self._article(
            body["snapshotId"], body.get("articleId"), body.get("expectedVersionId"),
        )
        index, heading = self._section(snapshot, body["sectionId"])

        output_id = "out_" + uuid4().hex
        row = {
            "_id": output_id,
            **key,
            "payload_hash": payload_hash,
            "lease_token_hash": _token_hash(body["leaseToken"]),
            "snapshot_id": body["snapshotId"],
            "article_id": article["id"],
            "expected_version_id": body.get("expectedVersionId"),
            "section_id": body["sectionId"],
            "section_index": index,
            "output": {
                "sectionId": body["sectionId"],
                "text": f"[MOCK P6.3] (nội dung thử) Đây là mục “{heading}”. Đoạn này dùng để kiểm tra tiến độ viết và duyệt bài.",
            },
            "mode": "mock",
            "usage": dict(MOCK_USAGE),
            "status": "staged",
            "created_at": now(),
        }
        try:
            self.outputs.insert_one(row)
        except DuplicateKeyError:
            existing = self.outputs.find_one(key)
            if not existing:
                raise self._usage_unknown() from None
            return self._replay(existing, payload_hash)
        return self._stage_response(row)

    @staticmethod
    def _grant(raw: object) -> dict:
        if not isinstance(raw, dict):
            raise WritingJobService._not_dispatched("Live job cần grant của Nest")
        if set(raw) != {"provider", "model", "inputTokenLimit", "outputTokenLimit"}:
            raise WritingJobService._not_dispatched("Grant live có các trường không hợp lệ")
        provider, model = raw.get("provider"), raw.get("model")
        input_limit, output_limit = raw.get("inputTokenLimit"), raw.get("outputTokenLimit")
        if not isinstance(provider, str) or not provider.strip() or not isinstance(model, str) or not model.strip():
            raise WritingJobService._not_dispatched("Grant cần provider và model")
        if any(isinstance(value, bool) or not isinstance(value, int) or value <= 0
               for value in (input_limit, output_limit)):
            raise WritingJobService._not_dispatched("Giới hạn token trong grant phải là số nguyên dương")
        return {"provider": provider, "model": model,
                "inputTokenLimit": input_limit, "outputTokenLimit": output_limit}

    @staticmethod
    def _input_token_upper_bound(request: dict) -> int:
        payload = json.dumps(request, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        messages = request.get("messages") or []
        system = request.get("system") or []
        # The UTF-8 payload bounds text tokens; this covers provider framing and message delimiters.
        return len(payload) + 256 + 128 * len(messages) + 64 * len(system)

    def _prepare_live(self, body: dict) -> dict:
        grant = self._grant(body.get("grant"))
        settings = self.settings
        if not settings or not settings.writing_batch_live_enabled:
            raise self._not_dispatched("Live batch đang tắt trong Writer Settings")
        if not settings.opencode_api_key.strip() or not settings.writing_batch_provider_id.strip():
            raise self._not_dispatched("Writer chưa cấu hình credentials và provider cho live batch")
        if grant["provider"] != settings.writing_batch_provider_id:
            raise self._not_dispatched("Provider trong grant không khớp Writer Settings")

        special = body["sectionId"] in ("faq", "refine")
        task = body["sectionId"] if special else ("intro" if body["sectionId"] == "intro" else "section")
        if not self.llm or not callable(getattr(self.llm, "live_request", None)) \
                or not callable(getattr(self.llm, "live_call", None)):
            raise self._not_dispatched("Adapter Writer không hỗ trợ live batch")
        try:
            configured_model = self.llm.model_for(task)
            if self.llm.model_for("intro") != self.llm.model_for("section"):
                raise self._not_dispatched("Intro và section chưa dùng chung một model live")
            if configured_model != grant["model"]:
                raise self._not_dispatched("Model trong grant không khớp model của tác vụ Writer")
            article, _group, raw_snapshot = self._article(
                body["snapshotId"], body.get("articleId"), body.get("expectedVersionId"), live=True,
            )
            snapshot = validate_topic_snapshot(raw_snapshot)
            index = None if special else self._section(snapshot, body["sectionId"])[0]
            outline_version = self.store.get_version(article.get("outline_version_id"))
            if not outline_version:
                raise ApiError(409, "OUTLINE_NOT_FOUND", "Bản viết chưa có dàn ý đã lưu")
            doc = self._outline_doc(article, snapshot, outline_version)

            current_version_id = article.get("draft_version_id")
            current = self.store.get_version(current_version_id) if current_version_id else None
            if current:
                current_content = current["content"]
                if current_content.get("generationMode") == "mock":
                    raise self._not_dispatched("Không thể chạy live trên bản nháp hoặc snapshot mock")
                current_snapshot = current_content.get("snapshot")
                if current_snapshot and current_snapshot.get("snapshotId") != snapshot["snapshotId"]:
                    raise ApiError(409, "SNAPSHOT_MISMATCH", "Bản thảo đã đổi nguồn")
            finished = parts_of(current["content"]) if current else []
            written = [
                (heading_of(doc, part.index), part.text)
                for part in finished if part.complete and part.text and part.index < index
            ] if index is not None else [
                (heading_of(doc, part.index), part.text)
                for part in finished if part.complete and part.text
            ]

            from writer.draft_service import (DraftService, auto_fix_findings, invalid_measurement_quotes,
                                               refine_packet, refine_protected, section_packet, warning_quotes)

            drafts = DraftService(self.store, self.be, self.llm, knowledge_dir=settings.knowledge_dir)
            cached = drafts._cached(article, doc)
            prompt = load_prompt("writer", task=task)
            findings = []
            if task == "faq":
                questions = list(doc.get("outline", {}).get("faq") or [])
                if not questions:
                    raise self._not_dispatched("Dàn ý không có câu hỏi FAQ")
                from writer.context import tagged
                packet = tagged("du_lieu", "Câu hỏi cần giữ nguyên:\n" + "\n".join(questions)
                                + "\n\n" + "\n\n".join(f"## {h}\n{text}" for h, text in written))
            elif task == "refine":
                if not current or not all(p.complete for p in parts_of(current["content"])):
                    raise self._not_dispatched("Không thể chạy live trên bản nháp hoặc snapshot mock")
                report = current.get("report")
                if not isinstance(report, dict) or not isinstance(report.get("findings"), list):
                    raise self._not_dispatched("Chưa có báo cáo rule để xác nhận bản nháp an toàn cho refine")
                if any(isinstance(item, dict) and item.get("level") in ("H", "B")
                       for item in report["findings"]):
                    raise ApiError(422, "JOB_REFINE_BLOCKED", "Bản nháp còn lỗi chặn; bỏ qua refine tự động")
                findings = auto_fix_findings(report)
                packet = refine_packet(doc, parts_of(current["content"]), findings, current["content"].get("faq", []))
            else:
                packet = section_packet(doc, index, written)
            request, prompt_version = self.llm.live_request(
                task, prompt, cached, packet, grant["outputTokenLimit"],
            )
            if special:
                from writer.draft_service import FaqAnswers
                from writer.llm import TOOL
                schema = FaqAnswers if task == "faq" else ReviewEdits
                request["tools"] = [{"name": TOOL, "description": "Gửi kết quả",
                                     "input_schema": schema.model_json_schema(by_alias=True)}]
                request["tool_choice"] = {"type": "any" if settings.writer_force_tool else "auto"}
                prompt_version = hashlib.sha256(
                    (prompt_version + json.dumps(request["tools"], sort_keys=True, ensure_ascii=False)
                     + json.dumps(request["tool_choice"], sort_keys=True)).encode("utf-8")
                ).hexdigest()
            if request.get("model") != grant["model"] or request.get("max_tokens") != grant["outputTokenLimit"]:
                raise self._not_dispatched("Adapter không giữ model hoặc output token limit trong grant")
            if self._input_token_upper_bound(request) > grant["inputTokenLimit"]:
                raise self._not_dispatched("Prompt vượt input token limit trong grant")
            return {
                "article": article, "snapshot": snapshot, "index": index, "task": task,
                "questions": list(doc.get("outline", {}).get("faq") or []),
                "current": current,
                "protectedBySection": refine_protected(doc) if task == "refine" else {},
                "invalidMeasurements": invalid_measurement_quotes(findings),
                "linkLeads": warning_quotes(findings, "WR-83"),
                "findings": findings,
                "doc": doc, "grant": grant, "request": request, "promptVersion": prompt_version,
            }
        except ApiError as error:
            # The API reads JOB_REFINE_BLOCKED to stop offering a retry that would fail again.
            if error.code in ("JOB_NOT_DISPATCHED", "JOB_REFINE_BLOCKED"):
                raise
            raise self._not_dispatched(error.message) from None
        except Exception:
            raise self._not_dispatched("Không thể chuẩn bị prompt live từ snapshot đã lưu") from None

    @staticmethod
    def _live_usage(raw: object, model: str, prompt_version: str) -> dict | None:
        if not isinstance(raw, dict):
            return None
        required = ("inputTokens", "outputTokens")
        if any(isinstance(raw.get(name), bool) or not isinstance(raw.get(name), int) or raw[name] < 0
               for name in required):
            return None
        usage = {"mode": "live", "model": model,
                 "inputTokens": raw["inputTokens"], "outputTokens": raw["outputTokens"]}
        for name in ("cacheReadTokens", "cacheWriteTokens"):
            value = raw.get(name, 0)
            if isinstance(value, bool) or not isinstance(value, int) or value < 0:
                return None
            usage[name] = value
        usage["promptVersion"] = prompt_version
        duration = raw.get("durationMs")
        if duration is not None and not isinstance(duration, bool) and isinstance(duration, int) and duration >= 0:
            usage["durationMs"] = duration
        return usage

    def _stage_live(self, body: dict, payload_hash: str, key: dict) -> dict:
        prepared = self._prepare_live(body)
        grant = prepared["grant"]
        output_id = "out_" + uuid4().hex
        row = {
            "_id": output_id, **key, "payload_hash": payload_hash,
            "lease_token_hash": _token_hash(body["leaseToken"]),
            "snapshot_id": body["snapshotId"], "article_id": prepared["article"]["id"],
            "expected_version_id": body.get("expectedVersionId"), "section_id": body["sectionId"],
            "section_index": prepared["index"], "mode": "live", "provider": grant["provider"],
            "model": grant["model"], "input_token_limit": grant["inputTokenLimit"],
            "output_token_limit": grant["outputTokenLimit"], "status": "running", "created_at": now(),
        }
        try:
            self.outputs.insert_one(row)
        except DuplicateKeyError:
            existing = self.outputs.find_one(key)
            if not existing:
                raise self._usage_unknown() from None
            return self._replay(existing, payload_hash)
        except Exception:
            raise self._not_dispatched("Không thể ghi nhận lượt live trước khi gọi provider") from None

        try:
            response = self.llm.live_call(prepared["request"])
        except Exception:
            self.outputs.update_one({"_id": output_id, "status": "running"},
                                    {"$set": {"status": "unknown", "finished_at": now()}})
            raise self._usage_unknown() from None

        response = response if isinstance(response, dict) else {}
        if response.get("model") is not None and response["model"] != grant["model"]:
            self.outputs.update_one({"_id": output_id, "status": "running"}, {"$set": {
                "status": "unknown", "response_model": response["model"], "finished_at": now(),
            }})
            raise self._usage_unknown()
        usage = self._live_usage(response.get("usage"), grant["model"], prepared["promptVersion"])
        if usage is None:
            self.outputs.update_one({"_id": output_id, "status": "running"},
                                    {"$set": {"status": "unknown", "finished_at": now()}})
            raise self._usage_unknown()
        duration = response.get("durationMs")
        if isinstance(duration, int) and not isinstance(duration, bool) and duration >= 0:
            usage["durationMs"] = duration

        raw_text = response.get("text") if isinstance(response.get("text"), str) else ""
        tool_input = response.get("toolInput")
        complete = response.get("stopReason") in ("end_turn", "stop_sequence") or (
            response.get("stopReason") == "tool_use" and isinstance(tool_input, dict)
        )
        task = prepared.get("task", "section")
        output = None
        if task == "faq" and complete:
            try:
                from writer.draft_service import FaqAnswers
                parsed = (FaqAnswers.model_validate(tool_input, strict=True) if isinstance(tool_input, dict)
                          else FaqAnswers.model_validate_json(raw_text, strict=True))
                output = {"faq": [{"question": q, "answer": clean_text(parsed.answers[i]) if i < len(parsed.answers) else ""}
                                  for i, q in enumerate(prepared["questions"])]}
                if len(parsed.answers) != len(prepared["questions"]):
                    output = None
            except Exception:
                output = None
        elif task == "refine" and complete:
            try:
                from writer.draft_service import refine_faq

                parsed = (ReviewEdits.model_validate(tool_input, strict=True) if isinstance(tool_input, dict)
                          else ReviewEdits.model_validate_json(raw_text, strict=True))
                edits = parsed.edits
                original = parts_of(prepared["current"]["content"])
                keyword = tuple(filter(None, [prepared["doc"]["outline"].get("focusKeyword")]))
                revised, applied = apply_edits(original, edits, keyword,
                                               protected_by_section=prepared["protectedBySection"],
                                               invalid_measurements=prepared["invalidMeasurements"],
                                               link_leads=prepared["linkLeads"])
                faq = prepared["current"]["content"].get("faq", [])
                kept_faq = refine_faq(faq, parsed.remove_faq, prepared["findings"])
                output = {"parts": [{"index": p.index, "text": p.text, "complete": p.complete} for p in revised],
                          "applied": len(applied) + len(faq) - len(kept_faq)}
                if kept_faq != faq:
                    output["faq"] = kept_faq
            except Exception:
                output = None
        else:
            part = make_part(prepared["index"], raw_text, complete,
                             other_headings(prepared["doc"], prepared["index"]))
            if part.text:
                output = {"sectionId": body["sectionId"], "text": part.text}
        if (not raw_text.strip() and not isinstance(tool_input, dict)) or output is None:
            reason = "empty_output"
        elif not complete:
            reason = "truncated_output"
        else:
            reason = None
        if reason:
            self.outputs.update_one({"_id": output_id, "status": "running"}, {"$set": {
                "status": "rejected", "usage": usage, "reason": reason, "finished_at": now(),
            }})
            saved = self.outputs.find_one({"_id": output_id})
            if not saved or saved.get("status") != "rejected":
                raise self._usage_unknown()
            return self._rejected_response(saved)

        self.outputs.update_one({"_id": output_id, "status": "running"}, {"$set": {
            "status": "staged", "output": output,
            "usage": usage, "finished_at": now(),
        }})
        saved = self.outputs.find_one({"_id": output_id})
        if not saved or saved.get("status") != "staged":
            raise self._usage_unknown()
        return self._stage_response(saved)

    def _outline_doc(self, article: dict, snapshot: dict, outline_version: dict | None = None) -> dict:
        outline_version = outline_version or self.store.get_version(article.get("outline_version_id"))
        if not outline_version:
            raise ApiError(409, "OUTLINE_NOT_FOUND", "Bản viết chưa có dàn ý đã lưu")
        doc = outline_version["content"]
        if (doc.get("snapshot") or {}).get("snapshotId") != snapshot["snapshotId"]:
            raise ApiError(409, "SNAPSHOT_MISMATCH", "Dàn ý không còn thuộc snapshot của job")
        return {**doc, "snapshot": snapshot}

    def _draft_content(self, article: dict, snapshot: dict, section_index: int, output: dict,
                       mode: str = "mock") -> dict:
        outline_version = self.store.get_version(article.get("outline_version_id"))
        if not outline_version:
            raise ApiError(409, "OUTLINE_NOT_FOUND", "Bản viết chưa có dàn ý đã lưu")
        doc = outline_version["content"]
        if (doc.get("snapshot") or {}).get("snapshotId") != snapshot["snapshotId"]:
            raise ApiError(409, "SNAPSHOT_MISMATCH", "Dàn ý không còn thuộc snapshot của job")

        current_version_id = article.get("draft_version_id")
        current = self.store.get_version(current_version_id) if current_version_id else None
        if current:
            current_content = current["content"]
            current_snapshot = current_content.get("snapshot")
            if current_snapshot and current_snapshot.get("snapshotId") != snapshot["snapshotId"]:
                raise ApiError(409, "SNAPSHOT_MISMATCH", "Bản thảo đã đổi nguồn")
            parts = {part.index: part for part in parts_of(current_content)}
            faq = current_content.get("faq", [])
            head = current_content["draft"]
            links = current_content.get("links", [])
        else:
            mock_intro = "(nội dung thử) Đây là bài viết giả lập. Dùng bài này để thử xem và duyệt nội dung." \
                if mode == "mock" and len(snapshot["sections"]) > 1 else ""
            parts = {INTRO: Part(INTRO, mock_intro, bool(mock_intro))}
            parts.update({i: Part(i, "", False) for i in range(len(doc["outline"]["sections"]))})
            faq = [{"question": question, "answer": ""} for question in doc["outline"].get("faq", [])]
            head, links = None, []

        if mode == "mock":
            faq = [{"question": item["question"], "answer": "(nội dung thử) Đây là câu trả lời giả lập."}
                   for item in faq]
        if section_index not in parts:
            raise ApiError(409, "SECTION_NOT_FOUND", "sectionId không khớp dàn ý đã lưu")
        keep = [article["focus_keyword"], *article.get("secondary", []),
                *(word for section in doc["outline"]["sections"] for word in section.get("secondary") or [])]
        text, changes = clean_voice(output["text"], keep)
        output["cleaned"] = len(changes)
        parts[section_index] = Part(section_index, text, True)
        content = assemble(doc, list(parts.values()), faq, head, links)
        content["snapshot"] = snapshot
        if mode == "mock":
            content["generationMode"] = "mock"
        return content

    def _special_content(self, article: dict, snapshot: dict, row: dict) -> dict:
        version = self.store.get_version(article.get("draft_version_id"))
        if not version:
            raise ApiError(409, "NO_DRAFT", "FAQ/refine cần bản nháp hiện tại")
        content = dict(version["content"])
        if row["section_id"] == "faq":
            content["faq"] = row["output"]["faq"]
        elif row["section_id"] == "refine":
            parts = [Part(item["index"], item["text"], item["complete"])
                     for item in row["output"]["parts"]]
            doc = self._outline_doc(article, snapshot)
            revised_faq = row["output"].get("faq", content.get("faq", []))
            rebuilt = assemble(doc, parts, revised_faq, content.get("draft"), content.get("links", []))
            content = rebuilt
        else:
            raise ApiError(409, "SECTION_NOT_FOUND", "Tác vụ đặc biệt không hợp lệ")
        content["snapshot"] = snapshot
        return content

    def _completion_state(self, article_id: int, snapshot: dict, row: dict, mode: str, report: dict | None):
        completed = {
            item["section_id"] for item in self.outputs.find(
                {"article_id": article_id, "status": "committed"}, {"section_id": 1},
            )
        }
        completed.add(row["section_id"])
        required = {section["sectionId"] for section in snapshot.get("sections") or []}
        if mode == "live":
            required.add("intro")
        article_complete = required.issubset(completed)
        checkpoint = {
            "mode": mode,
            "completedSectionIds": sorted(required.intersection(completed) | {row["section_id"]}),
            "totalSections": len(required) if mode == "mock" else len(required) + int(bool(snapshot.get("faq"))) + 1,
        }
        has_blockers = not isinstance(report, dict) or any(
            isinstance(item, dict) and (item.get("level") in ("H", "B")
                                        or str(item.get("message", "")).startswith("CHECK_ERROR"))
            for item in report.get("findings", [])
        )
        if mode == "mock" and article_complete:
            variant_status = "mock"
        elif mode == "live" and article_complete:
            variant_status = "needs_review" if has_blockers else "ready"
        else:
            variant_status = "writing"
        return article_complete, checkpoint, variant_status, has_blockers

    def read_attempt(self, job_id: str, attempt: int, lease_token: str) -> dict:
        row = self.outputs.find_one({"job_id": job_id, "attempt": attempt})
        if not row:
            raise ApiError(404, "JOB_ATTEMPT_NOT_FOUND", "Không có output cho lượt này")
        if not hmac.compare_digest(row["lease_token_hash"], _token_hash(lease_token)):
            raise ApiError(409, "JOB_FENCE_REJECTED", "Lượt này không thuộc lease hiện tại")
        if row.get("status") == "committed":
            return row["result"]
        if row.get("status") == "rejected":
            return self._rejected_response(row)
        if row.get("status") == "staged":
            return self._stage_response(row)
        raise self._usage_unknown()

    def commit(self, job_id: str, body: dict, user: str) -> dict:
        row = self.outputs.find_one({"job_id": job_id, "attempt": body["attempt"]})
        if not row:
            raise ApiError(404, "STAGED_OUTPUT_NOT_FOUND", "Không có output đã stage cho job này")
        if row["_id"] != body["outputId"] or row["lease_token_hash"] != _token_hash(body["leaseToken"]):
            raise ApiError(409, "JOB_FENCE_REJECTED", "Output không thuộc lease hiện tại")
        if row.get("status") == "committed":
            return row["result"]
        if row.get("status") == "rejected":
            raise ApiError(409, "JOB_OUTPUT_REJECTED", "Output bị từ chối; không thể commit")
        if row.get("status") != "staged":
            raise self._usage_unknown()

        mode, raw_usage = row.get("mode", "mock"), row.get("usage")
        if mode == "live" and not isinstance(raw_usage, dict):
            raise self._usage_unknown()
        usage = dict(raw_usage or MOCK_USAGE)

        article = self.store.get_article(row["article_id"])
        if article and body["outputId"] in article.get("p6_output_ids", []):
            version = self.store.versions.find_one({"job_output_id": body["outputId"]})
            if not version:
                raise self._usage_unknown()
            version_id = version["_id"]
            report = version.get("report")
            snapshot = self.store.get_topic_snapshot(row["snapshot_id"])
            if not snapshot:
                raise self._usage_unknown()
            article_complete, checkpoint, variant_status, has_blockers = self._completion_state(
                article["id"], snapshot, row, mode, report,
            )
            if article.get("draft_version_id") == version_id:
                group = self.groups.group_for_article(article["id"])
                if not group or group.get("approved_article_id") != article["id"]:
                    self.groups.update_variant_state(article["id"], variant_status, checkpoint=checkpoint)
            result = {
                "status": "committed", "outputId": body["outputId"], "articleId": article["id"],
                "versionId": version_id, "mode": mode, "usage": usage,
                "needsReview": article_complete and mode == "live" and has_blockers,
            }
            if result["needsReview"]:
                result["reason"] = "Bản nháp còn lỗi chặn; bỏ qua refine tự động."
            self.outputs.update_one(
                {"_id": body["outputId"], "status": {"$ne": "committed"}},
                {"$set": {"status": "committed", "result": result, "committed_at": now()}},
            )
            return result

        article, _group, snapshot = self._article(
            row["snapshot_id"], row["article_id"], row.get("expected_version_id"), live=mode == "live",
        )
        if body["outputId"] in article.get("p6_output_ids", []):
            version_id = article.get("draft_version_id")
        else:
            content = (self._special_content(article, snapshot, row) if row["section_id"] in ("faq", "refine")
                       else self._draft_content(article, snapshot, row["section_index"], row["output"], mode))
            completed = {
                item["section_id"] for item in self.outputs.find(
                    {"article_id": article["id"], "status": "committed"}, {"section_id": 1},
                )
            }
            completed.add(row["section_id"])
            required = {section["sectionId"] for section in snapshot.get("sections") or []}
            if mode == "live":
                required.add("intro")
            article_complete = required.issubset(completed)
            ready = article_complete
            report = None
            if article_complete and mode == "live":
                from writer.draft_service import DraftService

                doc = self._outline_doc(article, snapshot)
                report = DraftService(self.store, self.be, self.llm,
                                      knowledge_dir=self.settings.knowledge_dir).check(article, doc, content)
                variant_status = "ready" if report.get("passed") else "needs_review"
            else:
                variant_status = ("mock" if mode == "mock" else "writing") if ready else "writing"
            article_complete, checkpoint, variant_status, has_blockers = self._completion_state(
                article["id"], snapshot, row, mode, report,
            )
            previous = self.store.get_version(article.get("draft_version_id"))
            skip_reason = None
            if row["section_id"] == "refine" and article_complete:
                if int(row["output"].get("applied", 0)) == 0:
                    skip_reason = "Không có chỉnh sửa an toàn; giữ nguyên bản nháp hiện tại."
                elif previous:
                    from writer.draft_service import _new_blockers, new_snapshot_blockers

                    before_report, after_report = previous.get("report") or {}, report or {}
                    if (_new_blockers(before_report, after_report)
                            or new_snapshot_blockers(snapshot, previous["content"], content, before_report, after_report)):
                        skip_reason = "Refine tạo lỗi chặn mới; giữ nguyên bản nháp trước đó."
            if skip_reason:
                version_id = article.get("draft_version_id")
                _, checkpoint, previous_status, _ = self._completion_state(
                    article["id"], snapshot, row, mode, previous.get("report") if previous else None,
                )
                self.groups.update_variant_state(article["id"], previous_status, checkpoint=checkpoint)
            else:
                if row["section_id"] == "refine" and previous and previous.get("report") and report:
                    content["autoFixed"] = auto_fixed(previous["report"], report)
                version_id = self.groups.commit_variant_draft(
                    article["id"], row.get("expected_version_id"), content, report, user,
                    job_output_id=body["outputId"],
                    note=(f"Mock P6.3 · {row['section_id']} · không gọi model" if mode == "mock"
                          else f"Live P6 · {row['section_id']}")
                         + (f" · dọn văn {row['output']['cleaned']} chỗ" if row["output"].get("cleaned") else ""),
                    variant_status=variant_status,
                    checkpoint=checkpoint,
                )
                if version_id is None:
                    raise ApiError(409, "STALE_VERSION", "Bản viết đã đổi sau khi output được stage")

        if article_complete:
            self._store_link_suggestions(article["id"], version_id)
        result = {
            "status": "committed", "outputId": body["outputId"], "articleId": article["id"],
            "versionId": version_id, "mode": mode, "usage": usage,
            "needsReview": article_complete and mode == "live" and has_blockers,
            **({"reason": skip_reason} if skip_reason else {}),
        }
        self.outputs.update_one(
            {"_id": body["outputId"], "status": {"$ne": "committed"}},
            {"$set": {"status": "committed", "result": result, "committed_at": now()}},
        )
        return result

    def _store_link_suggestions(self, article_id: int, expected_version_id: int) -> None:
        try:
            from writer.edit_service import EditService
            from writer.style import style_of

            # A skipped refine commits the same version again: nothing new to suggest.
            saved = self.store.get_version(expected_version_id)
            if saved and saved["content"].get("linkSuggestions"):
                return
            article = self.store.get_article(article_id)
            if (not article or article["draft_version_id"] != expected_version_id
                    or not style_of(article["style"]).get("addLinks", True)):
                return
            service = EditService(self.store, self.be, self.llm)
            result = service.deterministic_suggestions(article_id, getattr(self.settings, "external_links", "[]"))
            if result and result["versionId"] == expected_version_id:
                self.store.set_content_field(expected_version_id, "linkSuggestions", result)
        except Exception:
            logging.getLogger(__name__).warning("Không gợi ý được liên kết của lô", exc_info=True)
