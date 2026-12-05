"""Step 12: the user's edits, AI edits of a passage, repairing findings, skips and versions."""

from collections.abc import Iterator

from writer import views
from writer.be_client import BeError
from writer.citations import BOUNDARY, parse_markers
from writer.context import article_context, render_sources, tagged
from writer.draft_service import DraftService, current_draft
from writer.errors import ApiError
from writer.llm import LlmError, LlmIncomplete
from writer.models import DraftDoc, Skip
from writer.outline_service import current_outline, dump, fixable
from writer.parts import DisplayFilter, allowed_ids, assemble, heading_of, parts_of
from writer.prompts import load_prompt
from writer.sse import event


def _sentences(text: str) -> set[str]:
    return {s.strip() for s in BOUNDARY.split(text)[::2] if s.strip()}


def _kept(claims: list[dict], text: str) -> list[dict]:
    present = _sentences(text)
    return [c for c in claims if c["sentence"] in present]


def same_finding(finding: dict, rule_id: str, quote: str | None) -> bool:
    return finding["ruleId"] == rule_id and (finding.get("quote") or "") == (quote or "")


class EditService(DraftService):
    def save(self, article_id: int, doc: DraftDoc, user: str) -> dict:
        article = views.require_article(self.store, article_id)
        outline = current_outline(self.store, article)["content"]
        old = current_draft(self.store, article)["content"]
        incoming = dump(doc)
        draft = incoming["draft"]
        texts = {-1: draft["intro"], **{i: s["text"] for i, s in enumerate(draft["sections"])}}
        allowed = {-1: {i for s in draft["sections"] for i in s["sourceIds"]},
                   **{i: set(s["sourceIds"]) for i, s in enumerate(draft["sections"])}}
        draft["claims"] = [
            c for c in draft["claims"]
            if any(c["sentence"] in _sentences(t) and c["sourceId"] in allowed[i] for i, t in texts.items())
        ]
        before = {-1: old["draft"]["intro"], **{i: s["text"] for i, s in enumerate(old["draft"]["sections"])}}
        # A part stays unfinished until someone writes it: AI or the user.
        incoming["incomplete"] = [
            i for i, t in texts.items() if not t.strip() or (i in old["incomplete"] and t == before.get(i))
        ]
        sources, _, _ = self._facts(article, outline)
        report = self.check(outline, incoming, sources, False)
        version = self._save(article_id, incoming, report, "user", "Người sửa bài", user)
        return {"versionId": version, "report": report}

    def _facts(self, article: dict, outline: dict):
        sources, brief, _ = article_context(self.store, self.be, article, outline["brief"]["lockedHeadings"])
        return sources, brief, [render_sources(sources)]

    def ai_edit(self, article_id: int, index: int, selection: str | None, action: str, instruction: str | None) -> Iterator[str]:
        """Streams a replacement and ends with a proposal; nothing is saved."""
        try:
            article = views.require_article(self.store, article_id)
            outline = current_outline(self.store, article)["content"]
            part = parts_of(current_draft(self.store, article)["content"])[index + 1]
            target = selection or part.text
            _, brief, cached = self._facts(article, outline)
            lines = [
                f"Mục: {heading_of(outline, index)}",
                f"Hành động: {action}",
                f"Id nguồn được phép: {', '.join(allowed_ids(outline, index)) or '(không có)'}",
                "Cả mục:\n" + part.text,
                "Đoạn cần sửa:\n" + target,
            ]
            question = tagged("du_lieu", "\n".join(lines))
            if action == "custom":
                question += "\n" + tagged("yeu_cau", instruction or "")
            raw, shown = "", DisplayFilter()
            for chunk in self.llm.stream_text("edit", load_prompt("writer", task="edit"), cached, question, len(target.split()) * 6 + 400):
                raw += chunk
                if text := shown.feed(chunk):
                    yield event("delta", {"index": index, "text": text})
            if text := shown.flush():
                yield event("delta", {"index": index, "text": text})
            combined = part.text.replace(target, raw.strip(), 1) if target else raw.strip()
            new_text, new_claims = parse_markers(combined, set(allowed_ids(outline, index)))
            claims = _kept(part.claims, new_text)
            claims += [c for c in new_claims if c not in claims]
            yield event("proposal", {"sectionIndex": index, "text": new_text, "claims": claims})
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
        sources, _, _ = self._facts(article, outline)
        report = self.check(outline, version["content"], sources, judge)
        self.store.set_report(version["id"], report)
        return report

    def fix(self, article_id: int, rule_id: str | None, quote: str | None, user: str) -> Iterator[str]:
        try:
            article = views.require_article(self.store, article_id)
            outline = current_outline(self.store, article)["content"]
            version = current_draft(self.store, article)
            draft_doc = version["content"]
            sources, brief, cached = self._facts(article, outline)
            yield event("status", {"message": "Đang chấm rule"})
            # The baseline includes the judge, so a rewrite is compared like with like.
            report = self.check(outline, draft_doc, sources, True)
            stored = (version["report"] or {"findings": []})["findings"]
            if rule_id is None:
                skipped = article["skips"]
                wanted = [f for f in fixable(report) if not any(same_finding(f, s["ruleId"], s["quote"]) for s in skipped)]
            else:
                wanted = [f for f in report["findings"] if same_finding(f, rule_id, quote)]
                wanted = wanted or [f for f in stored if same_finding(f, rule_id, quote)]
            parts = parts_of(draft_doc)
            fixed = parts
            if wanted:
                fixed, report = yield from self.repair(article, outline, brief, sources, cached, parts, draft_doc["faq"], report, only=wanted, head=draft_doc["draft"])
            yield event("report", {"report": report})
            if fixed == parts:
                self.store.set_report(version["id"], report)
                yield event("status", {"message": "Không có đoạn nào được thay đổi"})
            else:
                new_doc = assemble(outline, fixed, draft_doc["faq"], draft_doc["draft"])
                self._save(article_id, new_doc, report, "ai", "AI sửa lỗi rule", user)
            yield event("done", {"detail": dump(views.detail(self.store, article_id))})
        except (LlmError, BeError, ApiError) as error:
            yield event("error", {"message": str(error)})

    def add_skip(self, article_id: int, skip: Skip) -> None:
        article = views.require_article(self.store, article_id)
        report = current_draft(self.store, article)["report"] or {"findings": []}
        found = [f for f in report["findings"] if same_finding(f, skip.rule_id, skip.quote)]
        if not found or any(f["level"] == "H" for f in found):
            raise ApiError(400, "CANNOT_SKIP", "Chỉ bỏ qua được lỗi mức B hoặc W đang có trong báo cáo")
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
