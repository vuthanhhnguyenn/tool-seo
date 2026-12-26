"""Bước 12: sửa tay, AI sửa đoạn chọn, đề xuất sửa lỗi, rà cả bài, cho qua lỗi và phiên bản."""

import json
import re
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextvars import copy_context
from hashlib import sha256

from writer import views
from writer.be_client import BeError
from writer.context import tagged
from writer.draft_service import DraftService, current_draft, same_finding, section_packet, skipped
from writer.encyclopedia import is_encyclopedia
from writer.errors import ApiError
from writer.llm import LlmError, LlmIncomplete
from writer.line_breaks import with_real_breaks
from writer.links import LinkPicks, Target, check_picks, deterministic_picks, live_links, position_for_anchor
from writer.models import DraftAiEdit, DraftChatModelOutput, DraftDoc, DraftLink, ReviewEdits
from writer.refine import safe_fill
from writer.outline_service import current_outline, dump, findings_text, fixable
from writer.outside import external_targets, is_allowed
from writer.parts import INTRO, Part, heading_of, make_part, other_headings, parts_of
from writer.prompts import load_prompt
from writer.sse import event
from writer.targeting import (
    find_target_candidates,
    resolve_range,
    same_target,
    same_target_context,
    target_part_index,
    verify_finding_target,
)

# Lỗi chỉ người dùng sửa được: điền vào chỗ này nghĩa là AI bịa.
USER_ONLY = {"WR-24"}
KIND_LABELS = {
    "lap_y": "Lặp ý", "lac_de": "Lạc đề", "dai_dong": "Dài dòng",
    "mau_thuan": "Mâu thuẫn", "loi_chan": "Lỗi chặn", "thieu_y": "Thiếu ý", "giong_van": "Giọng văn",
}


MISSING = re.compile(r"\[CẦN BỔ SUNG[^\]]*\]")
NUMBER = re.compile(r"\d[\d.,]*")


def _norm(text: str) -> str:
    return " ".join(text.casefold().split())


def _holder(finding: dict, parts: list[Part]) -> int | None:
    """Phần chứa lỗi; None khi không biết chỗ (title, meta, hay đoạn không còn)."""
    if needle := _norm(finding.get("quote") or ""):
        matches = [p for p in parts if p.complete and needle in _norm(p.text)]
        return matches[0].index if len(matches) == 1 and _norm(matches[0].text).count(needle) == 1 else None
    # WR-17 không có đoạn trích nhưng lời lỗi nói rõ chỗ thiếu từ khóa.
    if finding["ruleId"] == "WR-17":
        if "100 từ đầu" in finding["message"]:
            return INTRO
        if "đoạn cuối" in finding["message"]:
            return parts[-1].index
    return None


def _proposal(index: int, text: str, findings: list[dict]) -> str:
    return event("proposal", {
        "sectionIndex": index, "text": text, "claims": [],
        "findings": [{"ruleId": f["ruleId"], "message": f["message"], "quote": f.get("quote")} for f in findings],
    })


def _planned_targets(outline: dict, external_links: str) -> dict[int, list[Target]] | None:
    """None means a legacy outline; a present empty list is an explicit no-link decision."""
    sections = outline.get("outline", {}).get("sections", [])
    if not any(isinstance(section, dict) and "linkTargets" in section for section in sections):
        return None
    external_by_url = {target.url: target for target in external_targets(external_links)}
    by_section: dict[int, list[Target]] = {}
    for index, section in enumerate(sections):
        by_section[index] = []
        raw_targets = section.get("linkTargets")
        for raw in raw_targets if isinstance(raw_targets, list) else []:
            if not isinstance(raw, dict):
                continue
            target_id = raw.get("targetId", raw.get("id"))
            url, kind = raw.get("url"), raw.get("kind")
            title = raw.get("title")
            if not isinstance(target_id, str) or not isinstance(url, str):
                continue
            if kind == "external":
                allowed = external_by_url.get(url)
                if allowed is None:
                    continue
                title = allowed.title
            if not isinstance(title, str) or not title.strip():
                continue
            try:
                by_section[index].append(Target(
                    id=target_id,
                    title=title,
                    url=url,
                    kind=kind,
                    summary=raw.get("summary"),
                    purpose=raw.get("purpose"),
                    evidence_id=raw.get("evidenceId"),
                ))
            except ValueError:
                continue
    return by_section


def _section_ids(outline: dict) -> dict[int, str]:
    sections = outline.get("outline", {}).get("sections", [])
    frozen = (outline.get("snapshot") or {}).get("sections", [])
    result = {}
    for index, section in enumerate(sections):
        section_id = section.get("sectionId")
        if not section_id and index < len(frozen):
            section_id = frozen[index].get("sectionId")
        if isinstance(section_id, str) and section_id:
            result[index] = section_id
    return result


class EditService(DraftService):
    def save(self, article_id: int, doc: DraftDoc, user: str) -> dict:
        article = views.require_article(self.store, article_id)
        outline = current_outline(self.store, article)["content"]
        old = current_draft(self.store, article)["content"]
        incoming = dump(doc)
        draft = incoming["draft"]
        draft["claims"] = []
        # Links belong to the saved version: the client cannot change them here, only through set_links.
        incoming["links"] = old.get("links", [])
        # Suggestions belong to the version they were made for; a new version starts without them.
        incoming.pop("linkSuggestions", None)
        texts = {-1: draft["intro"], **{i: s["text"] for i, s in enumerate(draft["sections"])}}
        before = {-1: old["draft"]["intro"], **{i: s["text"] for i, s in enumerate(old["draft"]["sections"])}}
        # A part stays unfinished until someone writes it: AI or the user.
        incoming["incomplete"] = [
            i for i, t in texts.items() if not t.strip() or (i in old["incomplete"] and t == before.get(i))
        ]
        report = self.check(article, outline, incoming)
        version = self._save(article_id, incoming, report, "user", "Người sửa bài", user)
        return {"versionId": version, "report": report}

    def set_links(self, article_id: int, links: list[DraftLink], user: str, external_links: str = "[]") -> dict:
        """Saves chosen links; new links must still match their target and text version."""
        article = views.require_article(self.store, article_id)
        outline = current_outline(self.store, article)["content"]
        draft_version = current_draft(self.store, article)
        content = draft_version["content"]
        draft = content["draft"]
        texts = {INTRO: draft["intro"], **{i: s["text"] for i, s in enumerate(draft["sections"])}}
        section_ids = _section_ids(outline)
        planned = _planned_targets(outline, external_links)
        allowed_external = {target.url for target in external_targets(external_links)}
        old_links = content.get("links", [])
        validated = []

        def same_section(left: dict, right: dict) -> bool:
            if left.get("sectionId") and right.get("sectionId"):
                return left["sectionId"] == right["sectionId"]
            return left.get("sectionIndex") == right.get("sectionIndex")

        for model in links:
            if is_encyclopedia(model.url):  # a page opened before the rule still sends its old link
                continue
            raw = dump(model)
            previous = next((old for old in old_links
                             if same_section(old, raw)
                             and all(old.get(key) == raw.get(key) for key in ("anchor", "url", "kind"))), None)
            if previous is not None:
                if previous.get("kind") == "external" and not is_allowed(previous.get("url") or "", allowed_external, article):
                    raise ApiError(409, "LINK_TARGET_STALE", "Link ngoài không còn trong danh sách được phép. Hãy bỏ hoặc chọn lại link.")
                validated.append(previous)
                continue

            if raw["kind"] == "external" and not is_allowed(raw["url"], allowed_external, article):
                raise ApiError(409, "LINK_TARGET_STALE", "Link ngoài không còn trong danh sách được phép. Hãy bỏ hoặc chọn lại link.")
            if not re.match(r"^(https?://|/(?!/))", raw["url"], re.IGNORECASE):
                raise ApiError(409, "LINK_TARGET_STALE", "URL của link không hợp lệ. Hãy chọn lại đích.")
            if raw.get("versionId") is not None and raw["versionId"] != draft_version["id"]:
                raise ApiError(409, "LINKS_STALE", "Bài đã đổi sau khi tạo gợi ý. Hãy tìm gợi ý mới.")

            # Đích đã gắn ở mục này thì đổi chữ được; nguồn đã tra của bài không cần dàn ý gán trước.
            kept_target = any(same_section(old, raw) and all(old.get(key) == raw[key] for key in ("url", "kind")) for old in old_links)
            cited = raw["kind"] == "external" and raw["url"] not in allowed_external
            if planned is not None and not kept_target and not cited:
                index = raw["sectionIndex"]
                section_id = section_ids.get(index)
                if raw.get("sectionId") and section_id and raw["sectionId"] != section_id:
                    raise ApiError(409, "LINK_TARGET_STALE", "Mục của link đã thay đổi. Hãy tìm gợi ý mới.")
                candidates = planned.get(index, [])
                target_id = raw.get("targetId")
                target = next((item for item in candidates if target_id and item.id == target_id
                               and item.url == raw["url"]
                               and (item.kind == "external") == (raw["kind"] == "external")), None)
                if target is None and not target_id:
                    matches = [item for item in candidates if item.url == raw["url"]
                               and (item.kind == "external") == (raw["kind"] == "external")]
                    target = matches[0] if len(matches) == 1 else None
                if target is None:
                    raise ApiError(409, "LINK_TARGET_STALE", "Đích này không được gán cho mục đang chọn.")
                raw["targetId"], raw["title"] = target.id, target.title
                if section_id:
                    raw["sectionId"] = section_id

            if raw.get("start") is not None:
                position = position_for_anchor(texts.get(raw["sectionIndex"], ""), raw["anchor"])
                if (position is None or position["start"] != raw["start"] or position["end"] != raw["end"]
                        or (raw.get("quote") and raw["quote"] != position["quote"])):
                    raise ApiError(409, "LINKS_STALE", "Vị trí link đã đổi. Hãy tìm gợi ý mới.")
            validated.append(raw)

        kept = live_links(texts, validated, section_ids)
        incoming = {key: value for key, value in content.items() if key != "linkSuggestions"}
        incoming["links"] = kept
        report = self.check(article, outline, incoming)
        version = self._save(article_id, incoming, report, "user", f"Chọn link: {len(kept)}", user)
        self._carry_suggestions(content.get("linkSuggestions"), draft_version["id"], kept, version)
        return {"versionId": version, "report": report}

    def _carry_suggestions(self, stored: dict | None, old_version: int, kept: list[dict], new_version: int) -> None:
        """Choosing links leaves the text unchanged, so suggestions not taken stay valid on the new version."""
        if not stored or stored.get("versionId") != old_version:
            return
        taken = {(l.get("sectionIndex"), l.get("anchor"), l.get("url")) for l in kept}
        left = [
            {**s, "versionId": new_version} for s in stored.get("suggestions", [])
            if (s.get("sectionIndex"), s.get("anchor"), s.get("url")) not in taken
        ]
        self.store.set_content_field(new_version, "linkSuggestions", {**stored, "suggestions": left, "versionId": new_version})

    def deterministic_suggestions(self, article_id: int, external_links: str = "[]") -> dict | None:
        result = self.suggest_links(article_id, external_links, allow_ai=False)
        return result if result.get("versionId") else None

    def suggest_links(self, article_id: int, external_links: str = "[]", *, allow_ai: bool = True) -> dict:
        """Suggests section-assigned links; deterministic title matches come first, and nothing is saved."""
        try:
            article = views.require_article(self.store, article_id)
            outline_version = current_outline(self.store, article)
            outline = outline_version["content"]
            draft_version = current_draft(self.store, article)
            content = draft_version["content"]
            draft = content["draft"]
            parts = {INTRO: draft["intro"], **{i: s["text"] for i, s in enumerate(draft["sections"])}}
            section_ids = _section_ids(outline)
            existing = [DraftLink.model_validate(l) for l in content.get("links", [])]
            existing = [DraftLink.model_validate(link) for link in live_links(
                parts, [dump(link) for link in existing], section_ids,
            )]
            frozen = (outline.get("snapshot") or {}).get("sections", [])
            if not allow_ai and (content.get("generationMode") == "mock" or any(section.get("targets") for section in frozen)):
                sections = outline["outline"]["sections"]
                if len(frozen) == len(sections):
                    outline = {**outline, "outline": {**outline["outline"], "sections": [
                        {**section, "linkTargets": item.get("targets", [])} for section, item in zip(sections, frozen)
                    ]}}
            targets_by_section = _planned_targets(outline, external_links)
            if targets_by_section is None:
                targets = [Target.model_validate(target) for target in self.be.link_targets(
                    [article["focus_keyword"], *article["secondary"]],
                )]
                targets += external_targets(external_links)
            else:
                targets = list({(target.id, target.url): target for section in targets_by_section.values()
                                for target in section}.values())
            if not targets:
                return {"suggestions": [], "note": "Không có trang để link"}

            eligible_by_section = (
                {index: targets for index in parts} if targets_by_section is None else targets_by_section
            )
            deterministic = check_picks(
                deterministic_picks(parts, eligible_by_section), parts, targets, existing,
                targets_by_section=targets_by_section,
            )
            selected_urls = {target.url for _, target in deterministic}
            selected_links = []
            for pick, target in deterministic:
                position = position_for_anchor(parts[pick.section_index], pick.anchor)
                if position is None:
                    continue
                selected_links.append(DraftLink(
                    section_index=pick.section_index,
                    section_id=section_ids.get(pick.section_index),
                    target_id=target.id,
                    title=target.title,
                    anchor=pick.anchor,
                    quote=position["quote"],
                    start=position["start"],
                    end=position["end"],
                    version_id=draft_version["id"],
                    url=target.url,
                    kind="external" if target.kind == "external" else "internal",
                ))

            if targets_by_section is None:
                remaining_targets = [target for target in targets if target.url not in selected_urls]
                remaining_by_section = None
            else:
                remaining_by_section = {
                    index: [target for target in section if target.url not in selected_urls]
                    for index, section in targets_by_section.items()
                }
                remaining_targets = list({(target.id, target.url): target for section in remaining_by_section.values()
                                          for target in section}.values())

            base_links = [*existing, *selected_links]
            counts = {
                "internal": sum(link.kind == "internal" for link in base_links),
                "external": sum(link.kind == "external" for link in base_links),
            }
            per_section = {}
            for link in base_links:
                per_section[link.section_index] = per_section.get(link.section_index, 0) + 1
            candidates_by_section = (
                {index: remaining_targets for index in parts}
                if remaining_by_section is None else remaining_by_section
            )
            can_call_ai = any(
                per_section.get(index, 0) < 2
                and ((target.kind == "external" and counts["external"] < 2)
                     or (target.kind != "external" and counts["internal"] < 5))
                for index, section in candidates_by_section.items()
                for target in section
            )

            ai_pairs = []
            if can_call_ai and allow_ai:
                body = "\n\n".join(
                    f"[mục {i}] {'Mở bài' if i == INTRO else draft['sections'][i]['heading']}\n{text}"
                    for i, text in parts.items() if text
                )
                if targets_by_section is None:
                    pages = "\n".join(
                        " | ".join(value for value in (target.id, target.kind, target.title, target.purpose or "") if value)
                        for target in remaining_targets
                    )
                else:
                    pages = "\n".join(
                        f"[mục {index}] " + " | ".join(
                            value for value in (target.id, target.kind, target.title, target.purpose or "") if value
                        )
                        for index, section in remaining_by_section.items() for target in section
                    )
                chosen = "\n".join(f"mục {link.section_index}: {link.anchor}" for link in base_links) or "(chưa có)"
                question = "\n".join([
                    tagged("du_lieu", f"Bài cần gắn link:\n{body}"),
                    tagged("trang_dich", pages),
                    tagged("link_da_co", chosen),
                ])
                try:
                    picks = self.llm.json_call(
                        "links", load_prompt("writer", task="links"), self._cached(article, outline),
                        question, LinkPicks, 1500,
                    ).links
                except LlmError:
                    if not deterministic:
                        raise
                    picks = []  # Link khớp tên trang không cần AI, vẫn dùng được.
                ai_pairs = check_picks(
                    picks, parts, remaining_targets, base_links,
                    targets_by_section=remaining_by_section,
                )

                latest = views.require_article(self.store, article_id)
                if (latest["draft_version_id"] != draft_version["id"]
                        or latest["outline_version_id"] != outline_version["id"]):
                    return {"suggestions": [], "note": "Bài đã thay đổi trong lúc tìm link. Hãy thử lại."}

            suggestions = []
            for pick, target in [*deterministic, *ai_pairs]:
                position = position_for_anchor(parts[pick.section_index], pick.anchor)
                if position is None:
                    continue
                suggestion = {
                    "sectionIndex": pick.section_index,
                    "targetId": target.id,
                    "anchor": pick.anchor,
                    **position,
                    "versionId": draft_version["id"],
                    "url": target.url,
                    "title": target.title,
                    "kind": "external" if target.kind == "external" else "internal",
                    "reason": pick.reason,
                }
                if section_ids.get(pick.section_index):
                    suggestion["sectionId"] = section_ids[pick.section_index]
                suggestions.append(suggestion)
            return {
                "suggestions": suggestions,
                "note": "" if suggestions else ("AI không thấy chỗ hợp lý để link" if allow_ai else "Chưa có cụm từ khớp trang đích."),
                **({} if allow_ai else {"versionId": draft_version["id"]}),
            }
        except (LlmError, BeError) as error:
            raise ApiError(502, "LINKS_FAILED", str(error)) from None

    def prepare_ai_edit(self, article_id: int, body: DraftAiEdit) -> tuple[int, str, int, int]:
        article = views.require_article(self.store, article_id)
        version = current_draft(self.store, article)
        parts = parts_of(version["content"])
        index = body.section_index
        if not -1 <= index < len(parts) - 1:
            raise ApiError(400, "BAD_SECTION", "Không có mục này")
        text = parts[index + 1].text
        selection = body.selection
        selected_range = body.range
        if selection is None:
            return version["id"], text, 0, len(text)

        normalized = text.replace("\r\n", "\n").replace("\r", "\n")
        if selected_range:
            if (selected_range.version_id != version["id"]
                    or sha256(normalized.encode("utf-8")).hexdigest() != selected_range.text_hash.lower()):
                raise ApiError(409, "STALE_SELECTION", "Bài đã đổi, hãy chọn lại đoạn cần sửa")
            resolved = resolve_range(normalized, selected_range.start, selected_range.end, selection)
            if resolved is None:
                raise ApiError(409, "STALE_SELECTION", "Vùng chọn đã đổi, hãy chọn lại đoạn cần sửa")
            start, end = resolved
        else:
            start = normalized.find(selection)
            if start < 0:
                raise ApiError(409, "SELECTION_NOT_FOUND", "Đoạn bôi đen không còn trong mục, hãy chọn lại")
            if normalized.find(selection, start + 1) >= 0:
                raise ApiError(409, "AMBIGUOUS_SELECTION", "Có nhiều đoạn giống nhau, hãy chọn lại")
            end = start + len(selection)

        # Map LF offsets back to the stored text so surrounding CRLF is preserved.
        for newline in re.finditer(r"\r\n", text):
            if newline.start() < start:
                start += 1
            if newline.start() < end:
                end += 1
        return version["id"], text, start, end

    def ai_edit(self, article_id: int, body: DraftAiEdit, prepared: tuple[int, str, int, int]) -> Iterator[str]:
        """Stream the replacement, then propose the full section if the saved version still matches."""
        version_id, text, start, end = prepared
        index = body.section_index
        try:
            article = views.require_article(self.store, article_id)
            if article["draft_version_id"] != version_id:
                raise ApiError(409, "STALE_SELECTION", "Bài đã đổi, hãy chọn lại đoạn cần sửa")
            outline = current_outline(self.store, article)["content"]
            target = body.selection if body.selection is not None else text
            cached = self._cached(article, outline)
            lines = [
                f"Mục: {heading_of(outline, index)}",
                f"Hành động: {body.action}",
                "Cả mục:\n" + text,
                "Đoạn cần sửa:\n" + target,
            ]
            if body.range:
                lines.append("Vị trí đoạn cần sửa:\n" + text[max(0, start - 60):start]
                             + "⟦" + target + "⟧" + text[end:end + 60])
            question = tagged("du_lieu", "\n".join(lines))
            if body.action == "custom":
                question += "\n" + tagged("yeu_cau", body.instruction or "")
            if body.action == "fill":
                question = tagged("du_lieu", target) + "\n" + tagged("thong_tin_dan", body.instruction or "")
                if body.placeholder:
                    question += "\n" + tagged("cho_trong_can_dien", body.placeholder)
            raw = ""
            limit = len(target.split()) * 6 + 400
            for chunk in self.llm.stream_text("edit", load_prompt("writer", task="fill" if body.action == "fill" else "edit"), cached, question, limit):
                raw += chunk
                yield event("delta", {"index": index, "text": chunk})
            if views.require_article(self.store, article_id)["draft_version_id"] != version_id:
                raise ApiError(409, "STALE_SELECTION", "Bài đã đổi, hãy chọn lại đoạn cần sửa")
            replacement = raw if body.range else raw.strip()
            if body.action == "fill":
                if replacement.strip() == target.strip():
                    raise ApiError(422, "FILL_UNANSWERED", "Thông tin đã dán chưa trả lời được chỗ trống")
                if not safe_fill(target, replacement, body.instruction or "", body.placeholder):
                    raise ApiError(422, "INVALID_FILL", "Đề xuất thay đổi dữ kiện ngoài thông tin đã dán")
            new_text = text[:start] + replacement + text[end:]
            yield event("proposal", {"sectionIndex": index, "text": new_text, "claims": []})
        except LlmIncomplete:
            yield event("error", {"message": "AI bị ngắt giữa chừng, hãy thử lại"})
        except ApiError as error:
            yield event("error", {"code": error.code, "message": error.message})
        except (LlmError, BeError) as error:
            yield event("error", {"message": str(error)})

    def check_draft(self, article_id: int, judge: bool) -> dict:
        article = views.require_article(self.store, article_id)
        outline = current_outline(self.store, article)["content"]
        version = current_draft(self.store, article)
        report = self.check(article, outline, version["content"], judge)
        self.store.set_report(version["id"], report)
        return report

    def prepare_fix(
        self,
        article_id: int,
        rule_id: str | None,
        quote: str | None,
        target: dict | None,
        expected_version_id: int | None,
    ) -> dict:
        article = views.require_article(self.store, article_id)
        outline = current_outline(self.store, article)["content"]
        version = current_draft(self.store, article)
        if target and expected_version_id is None:
            raise ApiError(400, "VERSION_REQUIRED", "Yêu cầu target cần kèm phiên bản bài")
        if expected_version_id is not None and expected_version_id != version["id"]:
            raise ApiError(409, "STALE_FINDING", "Bài đã đổi, hãy kiểm tra lại lỗi trước khi sửa")
        if target and not verify_finding_target(version["content"], target, quote):
            raise ApiError(409, "STALE_FINDING", "Vị trí lỗi đã đổi, hãy kiểm tra lại trước khi sửa")

        report = self.check(article, outline, version["content"])
        self.store.set_report(version["id"], report)
        if rule_id is None:
            if target:
                raise ApiError(400, "BAD_FINDING", "Sửa hàng loạt không nhận target riêng")
            wanted = [
                finding for finding in fixable(report)
                if not skipped(finding, article["skips"], version["id"], report["findings"])
            ]
        else:
            matching = [
                finding for finding in report["findings"]
                if same_finding(finding, rule_id, quote)
            ]
            if target:
                wanted = [finding for finding in matching if same_target(finding.get("target"), target)]
                if not wanted and len(matching) == 1 and not matching[0].get("target"):
                    wanted = [{**matching[0], "target": target}]
            else:
                wanted = matching
            if not wanted:
                raise ApiError(409, "STALE_FINDING", "Lỗi không còn khớp với bài hiện tại, hãy kiểm tra lại")
            if len(wanted) > 1:
                raise ApiError(409, "AMBIGUOUS_FINDING", "Có nhiều lỗi trùng nội dung, hãy chọn đúng vị trí")
            if rule_id in {"WR-23", "WR-68"} and quote and not wanted[0].get("target"):
                candidates = find_target_candidates(version["content"], quote)
                if len(candidates) != 1:
                    raise ApiError(409, "STALE_FINDING", "Không xác định được đoạn lỗi. Hãy kiểm tra lại bài.")
                wanted = [{**wanted[0], "target": candidates[0]}]
        return {"article": article, "outline": outline, "version": version, "report": report, "wanted": wanted}

    def fix(
        self,
        article_id: int,
        rule_id: str | None,
        quote: str | None,
        user: str,
        target: dict | None = None,
        expected_version_id: int | None = None,
        prepared: dict | None = None,
    ) -> Iterator[str]:
        """Streams one proposal per section that holds a finding. Nothing is saved.

        Without `rule_id` only the blocking findings the user has not passed are fixed.
        """
        try:
            prepared = prepared or self.prepare_fix(article_id, rule_id, quote, target, expected_version_id)
            article = prepared["article"]
            outline = prepared["outline"]
            version = prepared["version"]
            draft_doc = version["content"]
            wanted = prepared["wanted"]
            yield event("status", {"message": "Đang chấm rule"})
            parts = parts_of(draft_doc)

            if rule_id is not None and wanted and wanted[0].get("target"):
                finding = wanted[0]
                index = target_part_index(finding["target"])
                if index is None or not -1 <= index < len(parts) - 1:
                    yield event("status", {"message": "Lỗi này nằm ngoài đoạn có thể sửa bằng AI"})
                    return
                part = parts[index + 1]
                cached = self._cached(article, outline)
                fixed = self._targeted_rewrite(draft_doc, outline, part, finding, cached)
                if fixed and fixed.complete:
                    yield _proposal(index, fixed.text, [finding])
                else:
                    yield event("status", {"message": "AI chưa tạo được đề xuất cho đúng đoạn lỗi"})
                return

            targets: dict[int, list[dict]] = {}
            for finding in wanted:
                if finding["ruleId"] in USER_ONLY:
                    continue
                if finding.get("target"):
                    index = target_part_index(finding["target"])
                    if index is None or not verify_finding_target(draft_doc, finding["target"], finding.get("quote")):
                        continue
                else:
                    index = _holder(finding, parts)
                if index is not None and parts[index + 1].complete:
                    targets.setdefault(index, []).append(finding)
            if not targets:
                yield event("status", {"message": "Không có đoạn nào cần sửa"})
                return
            cached = self._cached(article, outline)
            with ThreadPoolExecutor(max_workers=self.concurrency) as pool:
                jobs = {
                    pool.submit(copy_context().run, self._rewrite, outline, index, cached,
                                self._fix_question(outline, parts[index + 1], findings, cached)): (index, findings)
                    for index, findings in targets.items()
                }
                for job in as_completed(jobs):
                    index, findings = jobs[job]
                    part = job.result()
                    if part and part.complete:
                        yield _proposal(index, part.text, findings)
                    else:
                        yield event("status", {"message": f"AI bị ngắt giữa chừng, không đề xuất sửa mục {heading_of(outline, index)}"})
        except (LlmError, BeError, ApiError) as error:
            yield event("error", {"message": str(error)})

    def _targeted_rewrite(
        self,
        draft_doc: dict,
        outline: dict,
        part: Part,
        finding: dict,
        cached: list[str],
    ) -> Part | None:
        target = finding.get("target")
        resolved = verify_finding_target(draft_doc, target, finding.get("quote")) if target else None
        if not resolved or resolved["text"] != part.text:
            return None
        if (resolved["field"] == "intro" and part.index != INTRO) or (
            resolved["field"] == "section" and resolved["index"] != part.index
        ):
            return None
        start, end = resolved["start"], resolved["end"]
        # These rules quote only a prefix. Count and edit the same paragraph as Nest.
        if finding["ruleId"] in {"WR-23", "WR-68"}:
            start, end = 0, len(part.text)
            for gap in re.finditer(r"\n\s*\n", part.text):
                if gap.end() <= resolved["start"]:
                    start = gap.end()
                elif gap.start() >= resolved["end"]:
                    end = gap.start()
                    break
        selected = part.text[start:end]
        question = tagged("du_lieu", "\n".join([
            f"Mục: {heading_of(outline, part.index)}",
            "Hành động: custom",
            "Cả mục (chỉ để hiểu ngữ cảnh):\n" + part.text,
            "Đoạn cần sửa:\n" + selected,
            "Vị trí đoạn cần sửa:\n" + part.text[max(0, start - 60):start] + "⟦" + selected + "⟧" + part.text[end:end + 60],
        ]))
        instruction = (
            f"Sửa đúng lỗi {finding['ruleId']}: {finding['message']}. "
            "Chỉ trả về nội dung thay thế cho đoạn được đánh dấu ⟦ ⟧. "
            "Không thay đổi câu hoặc lần xuất hiện nào khác, kể cả khi chúng có cùng câu chữ. "
            "Giữ nguyên dữ kiện, số, đơn vị, mức chắc chắn và placeholder [CẦN BỔ SUNG]."
        )
        question += "\n" + tagged("yeu_cau", instruction)
        raw = ""
        try:
            limit = len(selected.split()) * 6 + 400
            for chunk in self.llm.stream_text(
                "edit", load_prompt("writer", task="edit"), cached, question, limit
            ):
                raw += chunk
        except (LlmIncomplete, LlmError):
            return None
        replacement = raw.strip()
        if not replacement:
            return None
        cleaned = make_part(part.index, replacement, True, other_headings(outline, part.index))
        if not cleaned.complete:
            return None
        return Part(part.index, part.text[:start] + cleaned.text + part.text[end:])

    def drop_missing(self, article_id: int, quote: str | None) -> Iterator[str]:
        """Đề xuất viết lại các mục còn [CẦN BỔ SUNG] mà không cần thông tin đó. Không lưu gì."""
        try:
            article = views.require_article(self.store, article_id)
            outline = current_outline(self.store, article)["content"]
            parts = parts_of(current_draft(self.store, article)["content"])
            targets = {}
            for part in parts:
                found = [m for m in MISSING.findall(part.text) if quote is None or m == quote]
                if found and part.complete:
                    targets[part.index] = (part, found)
            if not targets:
                yield event("status", {"message": "Không còn chỗ [CẦN BỔ SUNG] nào"})
                return
            yield event("status", {"message": f"AI đang bỏ chỗ thiếu ở {len(targets)} mục"})
            cached = self._cached(article, outline)
            with ThreadPoolExecutor(max_workers=self.concurrency) as pool:
                jobs = {
                    pool.submit(copy_context().run, self._rewrite, outline, index, cached, "\n".join([
                        section_packet(outline, index, shared=cached, pages=self.page_notes(outline, index)),
                        tagged("du_lieu", "Nội dung hiện tại:\n" + part.text),
                        tagged("cho_thieu", "\n".join(found)),
                    ]), "drop-missing"): (index, part, found)
                    for index, (part, found) in targets.items()
                }
                for job in as_completed(jobs):
                    index, part, found = jobs[job]
                    got = job.result()
                    # Không giữ đề xuất còn chỗ thiếu hoặc có con số mới: số mới là AI tự điền.
                    added = set(NUMBER.findall(got.text if got else "")) - set(NUMBER.findall(part.text))
                    if not got or not got.complete or MISSING.search(got.text) or added:
                        yield event("status", {"message": f"AI không bỏ được chỗ thiếu ở mục {heading_of(outline, index)}"})
                        continue
                    yield _proposal(index, got.text, [
                        {"ruleId": "Chỗ thiếu", "message": "Bỏ thông tin chưa có", "quote": q} for q in found])
        except (LlmError, BeError, ApiError) as error:
            yield event("error", {"message": str(error)})

    def review(self, article_id: int) -> Iterator[str]:
        """Rà cả bài một lượt (đặc tả §6.6): đề xuất sửa theo mục, không lưu gì."""
        try:
            article = views.require_article(self.store, article_id)
            outline = current_outline(self.store, article)["content"]
            version = current_draft(self.store, article)
            parts = {p.index: p for p in parts_of(version["content"])}
            yield event("status", {"message": "AI đang rà cả bài"})
            blocking = [
                f for f in (version["report"] or {"findings": []})["findings"]
                if f["level"] == "H" and f.get("quote") and f["ruleId"] not in USER_ONLY
                and not skipped(
                    f, article["skips"], version["id"], (version["report"] or {"findings": []})["findings"]
                )
            ]
            body = "\n\n".join(
                f"[mục {i}] {heading_of(outline, i)}\n{part.text}" for i, part in parts.items() if part.text
            )
            question = tagged("du_lieu", f"Bài cần rà:\n{body}")
            if blocking:
                question += "\n" + tagged("loi", findings_text(blocking))
            got = self.llm.json_call(
                "review", load_prompt("writer", task="review"), self._cached(article, outline), question, ReviewEdits, 2000)
            texts: dict[int, str] = {}
            reasons: dict[int, list[dict]] = {}
            for edit in got.edits:
                part = parts.get(edit.section_index)
                if not part or not edit.quote.strip():
                    continue
                text = texts.get(edit.section_index, part.text)
                if edit.quote not in text:
                    continue
                added = f"{edit.quote} {edit.replacement}" if edit.kind == "thieu_y" else edit.replacement
                texts[edit.section_index] = text.replace(edit.quote, added.strip(), 1).strip()
                reasons.setdefault(edit.section_index, []).append(
                    {"ruleId": KIND_LABELS[edit.kind], "message": edit.reason, "quote": edit.quote})
            if not texts:
                yield event("status", {"message": "AI không thấy chỗ nào cần sửa"})
                return
            for index in sorted(texts):
                yield _proposal(index, texts[index], reasons[index])
        except (LlmError, BeError, ApiError) as error:
            yield event("error", {"message": str(error)})

    def add_skip(self, article_id: int, skip) -> None:
        """Người dùng cho qua được mọi lỗi, kể cả mức H, khi có lý do (đặc tả §6.7)."""
        article = views.require_article(self.store, article_id)
        target = skip.target.model_dump(by_alias=True, exclude_none=True) if skip.target else None
        expected_version_id = skip.expected_version_id
        if target and expected_version_id is None:
            raise ApiError(400, "VERSION_REQUIRED", "Yêu cầu target cần kèm phiên bản bài")
        current_ids = {article["draft_version_id"], article["outline_version_id"]} - {None}
        if expected_version_id is not None and expected_version_id not in current_ids:
            raise ApiError(409, "STALE_FINDING", "Bài đã đổi, hãy tải lại lỗi trước khi cho qua")

        matches = []
        versions = [article["draft_version_id"], article["outline_version_id"]]
        if expected_version_id is not None:
            versions = [expected_version_id]
        for version_id in versions:
            version = views.version_of(self.store, version_id)
            if not version:
                continue
            report = version["report"] or {"findings": []}
            if target:
                if version["kind"] != "draft" or not verify_finding_target(version["content"], target, skip.quote):
                    continue
            matching = [
                finding for finding in report["findings"]
                if same_finding(finding, skip.rule_id, skip.quote)
            ]
            exact = [finding for finding in matching if same_target(finding.get("target"), target)] if target else matching
            if target and not exact and len(matching) == 1 and not matching[0].get("target"):
                exact = [{**matching[0], "target": target}]
            matches.extend((version_id, finding) for finding in exact)
        if len(matches) != 1:
            if len(matches) > 1:
                raise ApiError(409, "AMBIGUOUS_FINDING", "Có nhiều lỗi trùng nội dung, hãy chọn đúng vị trí")
            raise ApiError(409, "CANNOT_SKIP", "Lỗi này không còn trong báo cáo, hãy tải lại")

        version_id, finding = matches[0]
        if target and not same_target(finding.get("target"), target):
            raise ApiError(409, "STALE_FINDING", "Vị trí lỗi không còn khớp với báo cáo hiện tại")
        stored = dump(skip)
        stored.pop("expectedVersionId", None)
        stored["draftVersionId"] = version_id
        others = [
            existing for existing in article["skips"]
            if not (
                existing["ruleId"] == skip.rule_id
                and (existing.get("quote") or "") == (skip.quote or "")
                and (
                    same_target(existing.get("target"), target)
                    if target else existing.get("target") is None and existing.get("draftVersionId") in (None, version_id)
                )
            )
        ]
        self.store.update_article(article_id, skips=[*others, stored])

    def remove_skip(
        self,
        article_id: int,
        rule_id: str,
        quote: str | None,
        target: dict | None = None,
        expected_version_id: int | None = None,
    ) -> None:
        article = views.require_article(self.store, article_id)
        current_draft_version = article["draft_version_id"]
        if target and expected_version_id is None:
            raise ApiError(400, "VERSION_REQUIRED", "Yêu cầu target cần kèm phiên bản bài")
        allowed_versions = {current_draft_version}
        if not target:
            allowed_versions.add(article["outline_version_id"])
        if expected_version_id is not None and expected_version_id not in allowed_versions:
            raise ApiError(409, "STALE_FINDING", "Bài đã đổi, hãy tải lại trước khi hoàn tác")

        removable: set[int] = set()
        if target:
            version = views.version_of(self.store, current_draft_version)
            if not version or not verify_finding_target(version["content"], target, quote):
                raise ApiError(409, "STALE_FINDING", "Vị trí lỗi đã đổi, hãy kiểm tra lại trước khi hoàn tác")
            findings = (version["report"] or {"findings": []})["findings"]
            current = [
                f for f in findings
                if same_finding(f, rule_id, quote, target)
            ]
            if not current:
                matching = [f for f in findings if same_finding(f, rule_id, quote)]
                if len(matching) == 1 and not matching[0].get("target"):
                    current = [{**matching[0], "target": target}]
            if len(current) != 1:
                raise ApiError(409, "STALE_FINDING", "Lỗi không còn khớp với bài hiện tại")
            context_matches = []
            for index, skip in enumerate(article["skips"]):
                old_target = skip.get("target")
                if (
                    skip["ruleId"] != rule_id
                    or (skip.get("quote") or "") != (quote or "")
                    or not old_target
                ):
                    continue
                if same_target(old_target, target):
                    context_matches.append((index, skip))
                    continue
                if not same_target_context(old_target, target):
                    continue
                reanchored = [
                    finding for finding in findings
                    if same_finding(finding, rule_id, quote)
                    and finding.get("target")
                    and same_target_context(old_target, finding["target"])
                ]
                if len(reanchored) == 1 and same_target(reanchored[0]["target"], target):
                    context_matches.append((index, skip))
            if len(context_matches) == 1:
                removable.add(context_matches[0][0])
            elif not context_matches:
                legacy = [
                    (index, skip) for index, skip in enumerate(article["skips"])
                    if skip["ruleId"] == rule_id
                    and (skip.get("quote") or "") == (quote or "")
                    and not skip.get("target")
                    and skip.get("draftVersionId") in (None, current_draft_version)
                ]
                legacy_matches = [
                    (index, skip) for index, skip in legacy
                    if len([f for f in findings if same_finding(f, rule_id, quote)]) == 1
                ]
                if len(legacy_matches) == 1:
                    removable.add(legacy_matches[0][0])
        else:
            removable.update(
                index for index, skip in enumerate(article["skips"])
                if skip["ruleId"] == rule_id
                and (skip.get("quote") or "") == (quote or "")
                and not skip.get("target")
                and (expected_version_id is None or skip.get("draftVersionId") in (None, expected_version_id))
            )

        kept = [skip for index, skip in enumerate(article["skips"]) if index not in removable]
        # The finding counts again, so an approval given without it no longer holds.
        if removable and article["status"] == "approved":
            self.store.update_article(article_id, status="draft", approved_version_id=None)
        if removable:
            self.store.update_article(article_id, skips=kept)

    def chat(self, article_id: int, message: str, history: list[dict], target: str | None = None) -> dict:
        """Conversational draft assistant: natural Q&A + partial-patch edits (title, h1, meta, slug, intro, sections, faq)."""
        article = views.require_article(self.store, article_id)
        version = current_draft(self.store, article)
        doc = version["content"]
        draft = doc["draft"]
        sections = draft["sections"]

        article_meta = {
            "focusKeyword": article.get("focusKeyword", ""),
            "secondaryKeywords": article.get("secondaryKeywords", [])[:15],
            "intent": article.get("intent", ""),
            "intents": article.get("intents") or [],
            "pageType": article.get("pageType", ""),
        }
        draft_snapshot = {
            "title": draft.get("title", ""),
            "h1": draft.get("h1", ""),
            "meta": draft.get("meta", ""),
            "slug": draft.get("slug", ""),
            "intro": draft.get("intro", ""),
            "sections": [
                {"index": i, "level": s.get("level", 2), "heading": s.get("heading", ""), "text": s.get("text", "")}
                for i, s in enumerate(sections)
            ],
            "faq": doc.get("faq", []),
        }
        parts = [
            tagged("thong_tin_bai", json.dumps(article_meta, ensure_ascii=False)),
            tagged("bai_viet_hien_tai", json.dumps(draft_snapshot, ensure_ascii=False)),
        ]
        report_findings = (version.get("report") or {}).get("findings") or []
        if report_findings:
            compact_findings = [
                {"ruleId": f.get("ruleId"), "level": f.get("level"), "quote": f.get("quote"), "message": f.get("message")}
                for f in report_findings[:25]
            ]
            parts.append(tagged("loi_hien_tai", json.dumps(compact_findings, ensure_ascii=False)))
        if target:
            parts.append(tagged("pham_vi", f"Người dùng đang chọn tập trung vào phần: {target}"))
        if history:
            recent = history[-10:]
            rendered_history = "\n".join(
                f"{'Người dùng' if turn['role'] == 'user' else 'Trợ lý'}: {turn['content']}"
                for turn in recent
            )
            parts.append(tagged("lich_su_chat", rendered_history))
        parts.append(tagged("yeu_cau", message))

        prompt = load_prompt("draft-chat")
        answer = self.llm.json_call("draft-chat", prompt, [], "\n".join(parts), DraftChatModelOutput, 2800)
        reply = answer.reply.strip()
        patch = answer.patch
        has_changes = patch is not None and any(
            getattr(patch, f) is not None
            for f in ("title", "h1", "meta", "slug", "intro", "section_updates", "faq")
        )
        if not has_changes or patch is None:
            return {
                "reply": reply or "Mình đã đọc bài viết — bạn muốn mình góp ý hay chỉnh cụ thể đoạn nào?",
                "proposal": None,
                "report": None,
            }

        next_draft = {**draft, "sections": [dict(s) for s in sections]}
        if patch.title is not None:
            next_draft["title"] = patch.title.strip()
        if patch.h1 is not None:
            next_draft["h1"] = patch.h1.strip()
        if patch.meta is not None:
            next_draft["meta"] = patch.meta.strip()
        if patch.slug is not None:
            next_draft["slug"] = patch.slug.strip()
        if patch.intro is not None:
            next_draft["intro"] = patch.intro.strip()
        if patch.section_updates:
            for item in patch.section_updates:
                if 0 <= item.index < len(next_draft["sections"]):
                    sec = dict(next_draft["sections"][item.index])
                    if item.heading is not None and item.heading.strip():
                        sec["heading"] = item.heading.strip()
                    sec["text"] = item.text.strip()
                    next_draft["sections"][item.index] = sec

        next_faq = [dump(f) for f in patch.faq] if patch.faq is not None else doc.get("faq", [])
        proposal = with_real_breaks({**doc, "draft": next_draft, "faq": next_faq})
        outline = current_outline(self.store, article)["content"]
        report = self.check(article, outline, proposal)
        return {
            "reply": reply or "Mình đã chỉnh các phần bạn yêu cầu, bạn xem trước rồi bấm Áp dụng vào bài viết nhé.",
            "proposal": proposal,
            "report": report,
        }

    def version(self, article_id: int, version_id: int) -> dict:
        views.require_article(self.store, article_id)
        version = self.store.get_version(version_id)
        if not version or version["article_id"] != article_id:
            raise ApiError(404, "NOT_FOUND", "Không có phiên bản này")
        return version

    def restore(self, article_id: int, version_id: int, user: str) -> None:
        old = self.version(article_id, version_id)
        article = views.require_article(self.store, article_id)
        copy = self.store.add_version(article_id, old["kind"], old["content"], old["report"], "user", f"Khôi phục bản #{version_id}", user)
        if old["kind"] == "draft":
            self.store.update_article(article_id, draft_version_id=copy, status="draft", approved_version_id=None)
        else:
            status = "draft" if article["draft_version_id"] else "outline_review"
            self.store.update_article(article_id, outline_version_id=copy, status=status, approved_version_id=None)
