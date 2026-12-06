"""Step 10: outline generation with the rule fix loop, user edits and AI edits."""

import json
from collections.abc import Iterator

from writer import views
from writer.be_client import BeClient, BeError
from writer.context import article_context, render_sources, request_data, tagged
from writer.errors import ApiError
from writer.llm import Llm, LlmError
from writer.models import Outline, OutlineDoc, OutlineSection
from writer.prompts import load_prompt
from writer.sse import event
from writer.store import Store
from writer.style import shape_findings, style_of

MAX_FIXES = 2
MAX_TOKENS = 4000


def blocking(report: dict) -> list[dict]:
    return [f for f in report["findings"] if f["level"] in ("H", "B")]


def fixable(report: dict) -> list[dict]:
    # A finding the judge could not check is not something rewriting can repair.
    return [f for f in blocking(report) if not f["message"].startswith("CHECK_ERROR")]


def findings_text(findings: list[dict]) -> str:
    return "\n".join(f"{f['ruleId']}: {f['message']}" + (f" | trích: {f['quote']}" if f.get("quote") else "") for f in findings)


def dump(model) -> dict:
    return model.model_dump(by_alias=True, mode="json")


def current_outline(store: Store, article: dict) -> dict:
    version = views.version_of(store, article["outline_version_id"])
    if not version:
        raise ApiError(409, "NO_OUTLINE", "Bài chưa có dàn ý")
    return version


class OutlineService:
    def __init__(self, store: Store, be: BeClient, llm: Llm):
        self.store, self.be, self.llm = store, be, llm

    def _locked(self, article: dict) -> list[str]:
        version = views.version_of(self.store, article["outline_version_id"])
        return version["content"]["brief"]["lockedHeadings"] if version else []

    def _context(self, article: dict, locked: list[str]):
        sources, brief, company = article_context(self.store, self.be, article, locked)
        return sources, brief, [render_sources(sources)]

    def _check(self, article: dict, doc: dict, sources: list[dict], judge: bool) -> dict:
        report = self.be.check_outline({"outline": doc["outline"], "brief": doc["brief"], "sources": sources, "useJudge": judge})
        # The shape the user chose is checked here: the core rules know nothing about it.
        shape = shape_findings(doc["outline"], style_of(article["style"]))
        if not shape:
            return report
        return report | {"passed": False, "findings": [*report["findings"], *shape]}

    def _doc(self, article: dict, outline: Outline, brief: dict, chosen: int = 0) -> dict:
        data = dump(outline) | {"focusKeyword": article["focus_keyword"]}
        return {"outline": data, "chosenTitle": chosen, "brief": brief}

    def _save(self, article: dict, doc: dict, report: dict, author: str, note: str, user: str) -> int:
        version = self.store.add_version(article["id"], "outline", doc, report, author, note, user)
        status = "draft" if article["draft_version_id"] else "outline_review"
        self.store.update_article(article["id"], outline_version_id=version, status=status, approved_version_id=None)
        return version

    def generate(self, article_id: int, user: str) -> Iterator[str]:
        try:
            article = views.require_article(self.store, article_id)
            yield event("status", {"message": "Đang đọc catalog"})
            sources, brief, cached = self._context(article, self._locked(article))
            data = request_data(article, brief)
            yield event("status", {"message": "AI đang lập dàn ý"})
            answer = self.llm.json_call("outline", load_prompt("planner", task="outline"), cached, data, Outline, MAX_TOKENS)
            doc = self._doc(article, answer, brief)
            yield event("status", {"message": "Đang chấm rule"})
            report = self._check(article, doc, sources, True)
            for round_ in range(1, MAX_FIXES + 1):
                problems = fixable(report)
                if not problems:
                    break
                yield event("status", {"message": f"AI đang sửa lỗi ({round_}/{MAX_FIXES})"})
                question = "\n".join([
                    data, tagged("du_lieu", json.dumps(doc["outline"], ensure_ascii=False)), tagged("loi", findings_text(problems)),
                ])
                fixed = self.llm.json_call("outline-fix", load_prompt("planner", task="outline-fix"), cached, question, Outline, MAX_TOKENS)
                candidate = self._doc(article, fixed, brief)
                new_report = self._check(article, candidate, sources, True)
                # A rewrite is kept only when it leaves fewer blocking findings.
                if len(blocking(new_report)) < len(blocking(report)):
                    doc, report = candidate, new_report
            self._save(article, doc, report, "ai", "AI lập dàn ý", user)
            self.store.update_article(article_id, status="outline_review")
            yield event("done", {"detail": dump(views.detail(self.store, article_id))})
        except (LlmError, BeError, ApiError) as error:
            yield event("error", {"message": str(error)})

    def save(self, article_id: int, doc: OutlineDoc, user: str) -> dict:
        article = views.require_article(self.store, article_id)
        previous = views.version_of(self.store, article["outline_version_id"])
        incoming = dump(doc)
        headings = [s["heading"] for s in incoming["outline"]["sections"]]
        locked = self._locked(article)
        if previous:
            before = {s["heading"] for s in previous["content"]["outline"]["sections"]}
            # G-07: headings the user wrote or edited must survive later AI rewrites.
            locked = locked + [h for h in headings if h not in before]
        locked = [h for h in dict.fromkeys(locked) if h in headings]
        sources, brief, _ = self._context(article, locked)
        saved = {"outline": incoming["outline"] | {"focusKeyword": article["focus_keyword"]}, "chosenTitle": incoming["chosenTitle"], "brief": brief}
        report = self._check(article, saved, sources, False)
        version = self._save(article, saved, report, "user", "Người sửa dàn ý", user)
        return {"versionId": version, "report": report}

    def ai_edit(self, article_id: int, instruction: str, index: int | None) -> dict:
        """A proposal only: nothing is saved until the user accepts it."""
        article = views.require_article(self.store, article_id)
        doc = current_outline(self.store, article)["content"]
        sections = doc["outline"]["sections"]
        if index is not None and not 0 <= index < len(sections):
            raise ApiError(400, "BAD_SECTION", "Không có mục này")
        sources, brief, cached = self._context(article, doc["brief"]["lockedHeadings"])
        parts = [request_data(article, brief)]
        if index is None:
            parts.append(tagged("du_lieu", json.dumps(doc["outline"], ensure_ascii=False)))
        else:
            parts.append(tagged("du_lieu", "Các mục của bài:\n" + "\n".join(s["heading"] for s in sections)))
            parts.append(tagged("du_lieu", "Chỉ sửa mục này và trả lại đúng mục này:\n" + json.dumps(sections[index], ensure_ascii=False)))
        parts.append(tagged("yeu_cau", instruction))
        prompt = load_prompt("planner", task="outline-edit")
        if index is None:
            answer = self.llm.json_call("outline-edit", prompt, cached, "\n".join(parts), Outline, MAX_TOKENS)
            proposal = self._doc(article, answer, brief, doc["chosenTitle"])
        else:
            answer = self.llm.json_call("outline-edit-section", prompt, cached, "\n".join(parts), OutlineSection, 1500)
            changed = sections[:index] + [dump(answer)] + sections[index + 1:]
            proposal = {"outline": doc["outline"] | {"sections": changed}, "chosenTitle": doc["chosenTitle"], "brief": brief}
        return {"proposal": proposal, "report": self._check(article, proposal, sources, False)}

    def check(self, article_id: int, judge: bool) -> dict:
        article = views.require_article(self.store, article_id)
        version = current_outline(self.store, article)
        sources, _, _ = self._context(article, version["content"]["brief"]["lockedHeadings"])
        report = self._check(article, version["content"], sources, judge)
        self.store.set_report(version["id"], report)
        return report
