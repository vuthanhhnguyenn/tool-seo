"""Step 11: the article is written part by part, streamed, checked and repaired."""

from collections.abc import Iterator

from pydantic import BaseModel

from writer import views
from writer.be_client import BeClient, BeError
from writer.citations import strip_markers_for_display
from writer.context import article_context, render_sources, request_data, tagged
from writer.errors import ApiError
from writer.llm import Llm, LlmError, LlmIncomplete
from writer.outline_service import blocking, current_outline, dump, findings_text, fixable
from writer.parts import INTRO, DisplayFilter, Part, allowed_ids, assemble, heading_of, make_part, parts_of
from writer.prompts import load_prompt
from writer.sse import event
from writer.store import Store

MAX_FIXES = 2
WRITABLE = ("writing", "draft", "approved")


class FaqAnswers(BaseModel):
    answers: list[str]


def _norm(text: str) -> str:
    return " ".join(text.casefold().split())


def current_draft(store: Store, article: dict) -> dict:
    version = views.version_of(store, article["draft_version_id"])
    if not version:
        raise ApiError(409, "NO_DRAFT", "Bài chưa được viết")
    return version


def require_writable(article: dict) -> None:
    if article["status"] not in WRITABLE:
        raise ApiError(409, "OUTLINE_NOT_APPROVED", "Hãy duyệt dàn ý trước khi viết")


class DraftService:
    def __init__(self, store: Store, be: BeClient, llm: Llm):
        self.store, self.be, self.llm = store, be, llm

    def approve_outline(self, article_id: int) -> None:
        article = views.require_article(self.store, article_id)
        version = current_outline(self.store, article)
        if any(f["level"] == "H" for f in (version["report"] or {"findings": []})["findings"]):
            raise ApiError(409, "OUTLINE_BLOCKED", "Dàn ý còn lỗi mức H, hãy sửa trước")
        self.store.update_article(article_id, status="writing", approved_version_id=None)

    def _context(self, article_id: int):
        article = views.require_article(self.store, article_id)
        require_writable(article)
        doc = current_outline(self.store, article)["content"]
        sources, brief, _ = article_context(self.store, self.be, article, doc["brief"]["lockedHeadings"])
        # Identical for every part of the article, so Claude can cache it.
        return article, doc, sources, brief, [render_sources(sources)]

    def check(self, doc: dict, draft_doc: dict, sources: list[dict], judge: bool) -> dict:
        # Asked means asked: without forcing, code findings keep the judge away and its findings cannot be compared.
        body = {"draft": draft_doc["draft"], "outline": doc["outline"], "sources": sources, "useJudge": judge, "forceJudge": judge}
        return self.be.check_article(body)

    def _question(self, article: dict, brief: dict, doc: dict, index: int, previous: str) -> list[str]:
        sections = doc["outline"]["sections"]
        lines = ["Dàn ý (các heading): " + " | ".join(s["heading"] for s in sections)]
        if index == INTRO:
            lines.append("Viết: Mở bài.")
        else:
            s = sections[index]
            position = " (mục đầu tiên)" if index == 0 else " (mục cuối)" if index == len(sections) - 1 else ""
            lines += [
                f"Viết mục{position}: {s['heading']}",
                f"Mục tiêu: {s['goal']}",
                f"Từ khóa phụ của mục: {'; '.join(s['secondary']) or '(không có)'}",
                f"Độ dài dự kiến: {s['targetWords']} từ",
            ]
        lines.append(f"Id nguồn được phép: {', '.join(allowed_ids(doc, index)) or '(không có)'}")
        if previous:
            lines.append("Đoạn liền trước (để nối mạch, không lặp lại): " + previous.split("\n\n")[-1][-400:])
        return [request_data(article, brief), tagged("du_lieu", "\n".join(lines))]

    def _write(self, task: str, doc: dict, index: int, cached: list[str], question: str) -> Iterator[str]:
        """Streams one part. Returns (part, error); error is set only when nothing could be written."""
        yield event("section_start", {"index": index, "heading": heading_of(doc, index)})
        target = 200 if index == INTRO else doc["outline"]["sections"][index]["targetWords"]
        raw, complete, failure, shown = "", True, None, DisplayFilter()
        try:
            for chunk in self.llm.stream_text(task, load_prompt("writer", task=task), cached, question, target * 3 + 200):
                raw += chunk
                if text := shown.feed(chunk):
                    yield event("delta", {"index": index, "text": text})
        except LlmIncomplete:
            complete = False
        except LlmError as error:
            complete = False
            failure = None if raw else error
        if text := shown.flush():
            yield event("delta", {"index": index, "text": text})
        others = {s["heading"].strip().casefold() for i, s in enumerate(doc["outline"]["sections"]) if i != index}
        return make_part(index, raw, set(allowed_ids(doc, index)), complete, others), failure

    def _faq(self, article: dict, doc: dict, cached: list[str]) -> list[dict]:
        questions = doc["outline"]["faq"]
        if not questions:
            return []
        data = tagged("du_lieu", "Câu hỏi:\n" + "\n".join(questions))
        try:
            answers = self.llm.json_call("faq", load_prompt("writer", task="faq"), cached, data, FaqAnswers, 1500).answers
        except LlmError:
            answers = []
        return [
            {"question": q, "answer": strip_markers_for_display(answers[i]) if i < len(answers) else ""}
            for i, q in enumerate(questions)
        ]

    def _save(self, article_id: int, draft_doc: dict, report: dict | None, author: str, note: str, user: str) -> int:
        version = self.store.add_version(article_id, "draft", draft_doc, report, author, note, user)
        self.store.update_article(article_id, draft_version_id=version, status="draft", approved_version_id=None)
        return version

    def generate(self, article_id: int, user: str) -> Iterator[str]:
        parts: list[Part] = []
        faq: list[dict] = []
        doc, saved = None, False

        def rescue():
            # A closed tab or a failed check must not throw away what is already written.
            nonlocal saved
            if not saved and parts:
                saved = True
                self._save(article_id, assemble(doc, parts, faq), None, "ai", "Viết dở (ngắt giữa chừng)", user)

        try:
            article, doc, sources, brief, cached = self._context(article_id)
            order = [INTRO, *range(len(doc["outline"]["sections"]))]
            for step, index in enumerate(order, 1):
                yield event("status", {"message": f"AI đang viết {step}/{len(order)}: {heading_of(doc, index)}"})
                question = "\n".join(self._question(article, brief, doc, index, parts[-1].text if parts else ""))
                part, failure = yield from self._write("section", doc, index, cached, question)
                if failure and not any(p.text for p in parts):
                    raise failure
                parts.append(part)
                yield event("section_end", {"index": index, "complete": part.complete})
            faq = self._faq(article, doc, cached)
            yield event("status", {"message": "Đang chấm rule"})
            report = self.check(doc, assemble(doc, parts, faq), sources, True)
            parts, report = yield from self.repair(article, doc, brief, sources, cached, parts, faq, report)
            yield event("report", {"report": report})
            saved = True
            self._save(article_id, assemble(doc, parts, faq), report, "ai", "AI viết bài", user)
            yield event("done", {"detail": dump(views.detail(self.store, article_id))})
        except (LlmError, BeError, ApiError) as error:
            rescue()
            yield event("error", {"message": str(error)})
        finally:
            rescue()

    def repair(self, article: dict, doc: dict, brief: dict, sources: list[dict], cached: list[str],
               parts: list[Part], faq: list[dict], report: dict, only: list[dict] | None = None,
               head: dict | None = None) -> Iterator[str]:
        """Rewrites only the parts that hold a finding. Returns (parts, report)."""
        for round_ in range(1, MAX_FIXES + 1):
            problems = fixable(report) if only is None else only
            targets: dict[int, list[dict]] = {}
            for finding in problems:
                if quote := _norm(finding.get("quote") or ""):
                    holder = next((p for p in parts if p.complete and quote in _norm(p.text)), None)
                    if holder:
                        targets.setdefault(holder.index, []).append(finding)
            if not targets:
                break
            candidate = {p.index: p for p in parts}
            for index, findings in targets.items():
                yield event("status", {"message": f"AI đang sửa mục {heading_of(doc, index)} ({round_}/{MAX_FIXES})"})
                question = "\n".join([
                    *self._question(article, brief, doc, index, ""),
                    tagged("du_lieu", "Nội dung hiện tại:\n" + candidate[index].text),
                    tagged("loi", findings_text(findings)),
                ])
                part, _ = yield from self._write("section-fix", doc, index, cached, question)
                if part.complete:
                    candidate[index] = part
                yield event("section_end", {"index": index, "complete": part.complete})
            rewritten = [candidate[p.index] for p in parts]
            new_report = self.check(doc, assemble(doc, rewritten, faq, head), sources, True)
            if len(blocking(new_report)) >= len(blocking(report)):
                yield event("status", {"message": "Bản sửa không tốt hơn, giữ bản cũ"})
                break
            parts, report, only = rewritten, new_report, None
        return parts, report

    def regenerate(self, article_id: int, index: int, user: str) -> Iterator[str]:
        try:
            article, doc, sources, brief, cached = self._context(article_id)
            old = current_draft(self.store, article)["content"]
            parts = parts_of(old)
            if not -1 <= index < len(doc["outline"]["sections"]) or len(parts) != len(doc["outline"]["sections"]) + 1:
                raise ApiError(409, "OUTLINE_CHANGED", "Dàn ý đã đổi, hãy viết lại cả bài")
            previous = parts[index].text if index >= 0 else ""
            question = "\n".join(self._question(article, brief, doc, index, previous))
            yield event("status", {"message": f"AI đang viết lại: {heading_of(doc, index)}"})
            part, failure = yield from self._write("section", doc, index, cached, question)
            if failure:
                raise failure
            yield event("section_end", {"index": index, "complete": part.complete})
            parts[index + 1] = part
            draft_doc = assemble(doc, parts, old["faq"], old["draft"])
            report = self.check(doc, draft_doc, sources, False)
            yield event("report", {"report": report})
            self._save(article_id, draft_doc, report, "ai", f"AI viết lại: {heading_of(doc, index)}", user)
            yield event("done", {"detail": dump(views.detail(self.store, article_id))})
        except (LlmError, BeError, ApiError) as error:
            yield event("error", {"message": str(error)})
