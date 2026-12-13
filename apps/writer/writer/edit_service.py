"""Bước 12: sửa tay, AI sửa đoạn chọn, đề xuất sửa lỗi, rà cả bài, cho qua lỗi và phiên bản."""

import json
import re
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor, as_completed

from writer import views
from writer.be_client import BeError
from writer.context import tagged
from writer.draft_service import DraftService, current_draft, same_finding, section_packet, skipped
from writer.errors import ApiError
from writer.llm import LlmError, LlmIncomplete
from writer.links import LinkPicks, Target, check_picks, live_links
from writer.models import DraftDoc, DraftLink, ReviewEdits, Skip
from writer.outline_service import current_outline, dump, findings_text, fixable
from writer.parts import INTRO, Part, heading_of, make_part, other_headings, parts_of
from writer.prompts import load_prompt
from writer.sse import event

# Lỗi chỉ người dùng sửa được: điền vào chỗ này nghĩa là AI bịa.
USER_ONLY = {"WR-24"}
KIND_LABELS = {
    "lap_y": "Lặp ý", "lac_de": "Lạc đề", "dai_dong": "Dài dòng",
    "mau_thuan": "Mâu thuẫn", "loi_chan": "Lỗi chặn", "thieu_y": "Thiếu ý",
}


MISSING = re.compile(r"\[CẦN BỔ SUNG[^\]]*\]")
NUMBER = re.compile(r"\d[\d.,]*")


def _norm(text: str) -> str:
    return " ".join(text.casefold().split())


def _holder(finding: dict, parts: list[Part]) -> int | None:
    """Phần chứa lỗi; None khi không biết chỗ (title, meta, hay đoạn không còn)."""
    if needle := _norm(finding.get("quote") or ""):
        return next((p.index for p in parts if p.complete and needle in _norm(p.text)), None)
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


def _external_targets(raw: str) -> list[Target]:
    """Outside links the user allowed in EXTERNAL_LINKS; a broken list means none."""
    try:
        items = json.loads(raw or "[]")
        return [Target(id=f"ext:{i}", title=str(t["title"]), url=str(t["url"]), kind="external") for i, t in enumerate(items)]
    except (ValueError, TypeError, KeyError):
        return []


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
        texts = {-1: draft["intro"], **{i: s["text"] for i, s in enumerate(draft["sections"])}}
        before = {-1: old["draft"]["intro"], **{i: s["text"] for i, s in enumerate(old["draft"]["sections"])}}
        # A part stays unfinished until someone writes it: AI or the user.
        incoming["incomplete"] = [
            i for i, t in texts.items() if not t.strip() or (i in old["incomplete"] and t == before.get(i))
        ]
        report = self.check(article, outline, incoming)
        version = self._save(article_id, incoming, report, "user", "Người sửa bài", user)
        return {"versionId": version, "report": report}

    def set_links(self, article_id: int, links: list[DraftLink], user: str) -> dict:
        """Saves the chosen links beside the text; a link whose anchor is gone from its section is not kept."""
        article = views.require_article(self.store, article_id)
        outline = current_outline(self.store, article)["content"]
        content = current_draft(self.store, article)["content"]
        draft = content["draft"]
        texts = {INTRO: draft["intro"], **{i: s["text"] for i, s in enumerate(draft["sections"])}}
        kept = live_links(texts, [dump(l) for l in links])
        incoming = {**content, "links": kept}
        report = self.check(article, outline, incoming)
        version = self._save(article_id, incoming, report, "user", f"Chọn link: {len(kept)}", user)
        return {"versionId": version, "report": report}

    def suggest_links(self, article_id: int, external_links: str = "[]") -> dict:
        """Suggests links for the written article; nothing is saved. The AI only chooses among pages the code supplies."""
        try:
            article = views.require_article(self.store, article_id)
            outline = current_outline(self.store, article)["content"]
            content = current_draft(self.store, article)["content"]
            draft = content["draft"]
            parts = {INTRO: draft["intro"], **{i: s["text"] for i, s in enumerate(draft["sections"])}}
            existing = [DraftLink.model_validate(l) for l in content.get("links", [])]
            targets = [Target.model_validate(t) for t in self.be.link_targets([article["focus_keyword"], *article["secondary"]])]
            targets += _external_targets(external_links)
            if not targets:
                return {"suggestions": [], "note": "Không có trang để link"}
            body = "\n\n".join(
                f"[mục {i}] {'Mở bài' if i == INTRO else draft['sections'][i]['heading']}\n{text}" for i, text in parts.items() if text)
            pages = "\n".join(f"{t.id} | {t.kind} | {t.title}" for t in targets)
            chosen = "\n".join(f"mục {l.section_index}: {l.anchor}" for l in existing) or "(chưa có)"
            question = "\n".join([tagged("du_lieu", f"Bài cần gắn link:\n{body}"), tagged("trang_dich", pages), tagged("link_da_co", chosen)])
            got = self.llm.json_call("links", load_prompt("writer", task="links"), self._cached(article, outline), question, LinkPicks, 1500)
            kept = check_picks(got.links, parts, targets, existing)
            suggestions = [
                {"sectionIndex": p.section_index, "anchor": p.anchor, "url": t.url, "title": t.title,
                 "kind": "external" if t.kind == "external" else "internal", "reason": p.reason}
                for p, t in kept
            ]
            return {"suggestions": suggestions, "note": "" if suggestions else "AI không thấy chỗ hợp lý để link"}
        except (LlmError, BeError) as error:
            raise ApiError(502, "LINKS_FAILED", str(error)) from None

    def ai_edit(self, article_id: int, index: int, selection: str | None, action: str, instruction: str | None) -> Iterator[str]:
        """Streams a replacement and ends with a proposal; nothing is saved."""
        try:
            article = views.require_article(self.store, article_id)
            outline = current_outline(self.store, article)["content"]
            part = parts_of(current_draft(self.store, article)["content"])[index + 1]
            target = selection or part.text
            cached = self._cached(article, outline)
            lines = [
                f"Mục: {heading_of(outline, index)}",
                f"Hành động: {action}",
                "Cả mục:\n" + part.text,
                "Đoạn cần sửa:\n" + target,
            ]
            question = tagged("du_lieu", "\n".join(lines))
            if action == "custom":
                question += "\n" + tagged("yeu_cau", instruction or "")
            raw = ""
            for chunk in self.llm.stream_text("edit", load_prompt("writer", task="edit"), cached, question, len(target.split()) * 6 + 400):
                raw += chunk
                yield event("delta", {"index": index, "text": chunk})
            new_text = part.text.replace(target, raw.strip(), 1) if target else raw.strip()
            yield event("proposal", {"sectionIndex": index, "text": new_text, "claims": []})
        except LlmIncomplete:
            yield event("error", {"message": "AI bị ngắt giữa chừng, hãy thử lại"})
        except (LlmError, BeError, ApiError) as error:
            yield event("error", {"message": str(error)})

    def require_selection(self, article_id: int, index: int, selection: str | None) -> None:
        article = views.require_article(self.store, article_id)
        parts = parts_of(current_draft(self.store, article)["content"])
        if not -1 <= index < len(parts) - 1:
            raise ApiError(400, "BAD_SECTION", "Không có mục này")
        if selection and selection not in parts[index + 1].text:
            raise ApiError(400, "SELECTION_NOT_FOUND", "Đoạn bôi đen không còn trong mục, hãy chọn lại")

    def check_draft(self, article_id: int, judge: bool) -> dict:
        article = views.require_article(self.store, article_id)
        outline = current_outline(self.store, article)["content"]
        version = current_draft(self.store, article)
        report = self.check(article, outline, version["content"], judge)
        self.store.set_report(version["id"], report)
        return report

    def fix(self, article_id: int, rule_id: str | None, quote: str | None, user: str) -> Iterator[str]:
        """Streams one proposal per section that holds a finding. Nothing is saved.

        Without `rule_id` only the blocking findings the user has not passed are fixed.
        """
        try:
            article = views.require_article(self.store, article_id)
            outline = current_outline(self.store, article)["content"]
            version = current_draft(self.store, article)
            draft_doc = version["content"]
            yield event("status", {"message": "Đang chấm rule"})
            report = self.check(article, outline, draft_doc)
            stored = (version["report"] or {"findings": []})["findings"]
            if rule_id is None:
                wanted = [f for f in fixable(report) if not skipped(f, article["skips"])]
            else:
                wanted = [f for f in report["findings"] if same_finding(f, rule_id, quote)]
                wanted = wanted or [f for f in stored if same_finding(f, rule_id, quote)]
            parts = parts_of(draft_doc)
            targets: dict[int, list[dict]] = {}
            for finding in wanted:
                if finding["ruleId"] in USER_ONLY:
                    continue
                index = _holder(finding, parts)
                if index is not None and parts[index + 1].complete:
                    targets.setdefault(index, []).append(finding)
            if not targets:
                yield event("status", {"message": "Không có đoạn nào cần sửa"})
                return
            cached = self._cached(article, outline)
            with ThreadPoolExecutor(max_workers=self.concurrency) as pool:
                jobs = {
                    pool.submit(self._rewrite, outline, index, cached,
                                self._fix_question(outline, parts[index + 1], findings)): (index, findings)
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
                    pool.submit(self._rewrite, outline, index, cached, "\n".join([
                        section_packet(outline, index),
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

    def _fix_question(self, doc: dict, current: Part, findings: list[dict]) -> str:
        return "\n".join([
            section_packet(doc, current.index),
            tagged("du_lieu", "Nội dung hiện tại:\n" + current.text),
            tagged("loi", findings_text(findings)),
        ])

    def _rewrite(self, doc: dict, index: int, cached: list[str], question: str, task: str = "section-fix") -> Part | None:
        """One section rewrite outside the streaming loop. None when nothing could be written."""
        limit = self._request(doc, index)[1]
        raw, complete = "", True
        try:
            for chunk in self.llm.stream_text(task, load_prompt("writer", task=task), cached, question, limit):
                raw += chunk
        except LlmIncomplete:
            complete = False
        except LlmError:
            return None
        return make_part(index, raw, complete, other_headings(doc, index))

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
                and not skipped(f, article["skips"])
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

    def add_skip(self, article_id: int, skip: Skip) -> None:
        """Người dùng cho qua được mọi lỗi, kể cả mức H, khi có lý do (đặc tả §6.7)."""
        article = views.require_article(self.store, article_id)
        findings = []
        for version_id in (article["draft_version_id"], article["outline_version_id"]):
            version = views.version_of(self.store, version_id)
            findings += ((version and version["report"]) or {"findings": []})["findings"]
        if not any(same_finding(f, skip.rule_id, skip.quote) for f in findings):
            raise ApiError(400, "CANNOT_SKIP", "Lỗi này không còn trong báo cáo, hãy tải lại")
        others = [s for s in article["skips"] if not (s["ruleId"] == skip.rule_id and s["quote"] == skip.quote)]
        self.store.update_article(article_id, skips=[*others, dump(skip)])

    def remove_skip(self, article_id: int, rule_id: str, quote: str | None) -> None:
        article = views.require_article(self.store, article_id)
        kept = [s for s in article["skips"] if not (s["ruleId"] == rule_id and (s["quote"] or "") == (quote or ""))]
        # The finding counts again, so an approval given without it no longer holds.
        if article["status"] == "approved":
            self.store.update_article(article_id, status="draft", approved_version_id=None)
        self.store.update_article(article_id, skips=kept)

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
