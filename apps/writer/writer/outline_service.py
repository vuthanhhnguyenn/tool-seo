"""Bước 10 (đặc tả §6.3): dàn ý bằng một lần gọi AI, chấm bằng rule code, FAQ lọc theo PAA, sửa lỗi khi bấm nút."""

import json
from collections.abc import Iterator

from writer import views
from writer.be_client import BeClient, BeError
from writer.brief import build_brief
from writer.context import render_facts, render_reference, request_data, tagged
from writer.errors import ApiError
from writer.keywords import SEMANTIC_LIMIT, deaccent
from writer.llm import Llm, LlmError, LlmIncomplete
from writer.models import Outline, OutlineDoc, OutlineSection
from writer.prompts import load_prompt
from writer.sse import event
from writer.store import Store
from writer.research_service import ResearchError, ResearchService
from writer.style import shape_findings, style_of
from writer.source_reader import SourceReader, SourceReadError

# Giới hạn một lần gọi lập dàn ý: nhỏ để không bị cắt giữa chừng (đặc tả §6.3).
MAX_TOKENS = 2500
# Dòng gửi lại đúng một lần khi câu trả lời bị cắt (đặc tả §6.3).
SHORTER = "Viết ngắn hơn: angle 1 câu, mỗi ý mustCover dưới 12 từ"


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


def cut_short(error: Exception) -> bool:
    """Câu trả lời dừng giữa chừng: LlmIncomplete, hoặc LlmError kèm 'bị cắt' theo cách json_call báo hôm nay."""
    return isinstance(error, LlmIncomplete) or "bị cắt" in str(error)


FAQ_HEADINGS = ("cau hoi thuong gap", "faq", "hoi dap")


def drop_faq_sections(outline: Outline) -> None:
    """Câu hỏi thường gặp đã có khối FAQ riêng: một mục H2 về FAQ chỉ làm bài lặp."""
    outline.sections = [
        s for s in outline.sections
        if not any(deaccent(s.heading).startswith(h) for h in FAQ_HEADINGS)
    ]


def fill_semantic(brief: dict, answer: Outline) -> None:
    """Nhóm ngữ nghĩa trống: điền từ entities AI đề xuất, nguồn ai (§6.3); có sẵn thì giữ nguyên."""
    if brief["keywordSet"]["semantic"] or not answer.entities:
        return
    brief["keywordSet"]["semantic"] = [
        {"keyword": text, "source": "ai", "volume": None}
        for text in list(dict.fromkeys(answer.entities))[:SEMANTIC_LIMIT]
    ]


class OutlineService:
    def __init__(self, store: Store, be: BeClient, llm: Llm, knowledge_dir: str = "./data/knowledge", settings=None):
        self.store, self.be, self.llm = store, be, llm
        self.knowledge_dir = knowledge_dir
        self._settings = settings

    def _locked(self, article: dict) -> list[str]:
        version = views.version_of(self.store, article["outline_version_id"])
        return version["content"]["brief"]["lockedHeadings"] if version else []

    def _context(self, article: dict, locked: list[str], keywords: dict | None = None) -> tuple[dict, str, str, list[str]]:
        """Brief v2 (§6.2) và hai khối cache: trả về (brief, facts cho bộ rule, catalog_text, cached).

        `keywords` là bộ từ khóa đã lưu (người dùng có thể đã bỏ hoặc thêm chip): dùng nó thay bộ mới dựng.
        """
        brief, catalog, catalog_text = build_brief(self.store, self.be, article, locked, self.knowledge_dir)
        if keywords is not None:
            brief["keywordSet"] = keywords
        facts = "" if article.get("research_mode") else render_facts(article, self.be.company())
        # render_reference đã tự khử thẻ trong dữ liệu; bọc bằng tagged() sẽ làm hỏng thẻ <san_pham>.
        cached = [f"<tham_khao>\n{render_reference(catalog)}\n</tham_khao>", tagged("thong_tin_hupuna", facts)]
        return brief, facts, catalog_text, cached

    def _question(self, article: dict, brief: dict) -> str:
        parts = [request_data(article, brief)]
        mandatory = [i for i in brief["requiredIdeas"] if i["id"].startswith("Y")]
        if mandatory:
            parts.append(tagged("y_bat_buoc", "\n".join(f"{i['id']}: {i['text']}" for i in mandatory)))
        opportunities = [i for i in brief["requiredIdeas"] if i["id"].startswith("O")]
        if opportunities:
            parts.append(tagged("co_hoi", "\n".join(f"{i['id']}: {i['text']}" for i in opportunities)))
        if brief["competitorHeadings"]:
            parts.append(tagged("heading_doi_thu", "\n".join(brief["competitorHeadings"])))
        if brief["competitorWordCounts"]:
            average = round(sum(brief["competitorWordCounts"]) / len(brief["competitorWordCounts"]))
            parts.append(tagged("du_lieu", f"Bài top trung bình {average} từ (chỉ để tham khảo, không đổi độ dài đã chọn)"))
        parts.append(tagged("bo_tu_khoa", self._keywords_text(brief)))
        return "\n".join(parts)

    @staticmethod
    def _keywords_text(brief: dict) -> str:
        pack = brief["keywordSet"]
        lines = []
        if pack["longTail"]:
            lines.append("Từ khóa dài (giao cho mục qua secondary; dạng câu hỏi nên thành heading của mục khi hợp ý định):")
            for item in pack["longTail"]:
                volume = f", lượt tìm {item['volume']}" if item.get("volume") is not None else ""
                lines.append(f"- {item['keyword']} (nguồn {item['source']}{volume})")
        if pack["lsi"]:
            lines.append("Cụm LSI (đưa vào terms, mỗi cụm giao đúng một mục):")
            lines += [f"- {item['keyword']}" for item in pack["lsi"]]
        if pack["semantic"]:
            lines.append("Nhóm ngữ nghĩa (giữ nguyên văn vào entities, chia cho terms):")
            lines += [f"- {item['keyword']}" for item in pack["semantic"]]
        else:
            lines.append("Nhóm ngữ nghĩa chưa có: hãy tự đề xuất trong entities, lấy từ heading đối thủ, câu hỏi PAA, từ khóa phụ và tài liệu sản phẩm tham khảo.")
        return "\n".join(lines)

    def _check(self, article: dict, doc: dict, facts: str, catalog_text: str, judge: bool = False) -> dict:
        brief_for_api = doc["brief"]
        report = self.be.check_outline({
            "outline": doc["outline"], "brief": brief_for_api, "facts": facts,
            "catalogText": catalog_text, "useJudge": judge,
        })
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
            if article.get("page_type") == "rewrite" and (not article.get("source") or article.get("source_url") != article.get("source", {}).get("url")):
                yield event("status", {"message": "Đang đọc bài cũ…"})
                try:
                    source = SourceReader(self._settings).read(article.get("source_url") or "")
                    snapshot = source["snapshot"] | {"url": article.get("source_url")}
                    self.store.update_article(article_id, source_json=__import__("json").dumps(snapshot, ensure_ascii=False))
                    article = views.require_article(self.store, article_id)
                except SourceReadError as error:
                    raise ApiError(422, "SOURCE_ERROR", str(error)) from None
                article["source"] = snapshot
            if article.get("page_type") == "rewrite":
                yield event("status", {"message": "Đang tra cứu thông tin mới…"})
                if not article.get("research"):
                    data = ResearchService(self.store, self._settings).run(article)
                    self.store.update_article(article_id, research=data)
                    article = views.require_article(self.store, article_id)
            if article.get("research_mode") and not article.get("research"):
                yield event("status", {"message": "Đang tìm tài liệu trên web…"})
                data = ResearchService(self.store, self._settings).run(article)
                self.store.update_article(article_id, research=data)
                article = views.require_article(self.store, article_id)
            yield event("status", {"message": "Đang dựng brief"})
            previous = views.version_of(self.store, article["outline_version_id"])
            # Người đã lưu dàn ý thì bộ từ khóa trên thẻ là của họ; bản AI chưa ai đụng thì dựng lại.
            edited = previous["content"]["brief"]["keywordSet"] if previous and previous["author"] == "user" else None
            brief, facts, catalog_text, cached = self._context(article, self._locked(article), edited)
            status = brief.pop("competitorStatus", None)
            if status:
                yield event("status", {"message": status})
            if not brief["references"]:
                yield event("status", {"message": "Chưa có tài liệu sản phẩm cho từ khóa này"})
            question = self._question(article, brief)
            yield event("status", {"message": "AI đang lập dàn ý"})
            prompt = load_prompt("planner", task="outline")
            try:
                answer = self.llm.json_call("outline", prompt, cached, question, Outline, MAX_TOKENS)
            except LlmError as error:
                if not cut_short(error):
                    raise
                yield event("status", {"message": "Dàn ý bị cắt vì quá dài, AI viết lại ngắn hơn"})
                answer = self.llm.json_call("outline", prompt, cached, f"{question}\n\n{SHORTER}", Outline, MAX_TOKENS)
            drop_faq_sections(answer)
            fill_semantic(brief, answer)
            doc = self._doc(article, answer, brief)
            yield event("status", {"message": "Đang chấm rule"})
            report = self._check(article, doc, facts, catalog_text)
            self._save(article, doc, report, "ai", "AI lập dàn ý", user)
            self.store.update_article(article_id, status="outline_review")
            yield event("done", {"detail": dump(views.detail(self.store, article_id))})
        except (LlmError, BeError, ApiError, ResearchError) as error:
            yield event("error", {"message": str(error)})

    def fix(self, article_id: int, user: str) -> Iterator[str]:
        """Nút "Sửa lỗi bằng AI" (§6.3): một lần outline-fix trên các lỗi đang có, lưu thành phiên bản mới."""
        try:
            article = views.require_article(self.store, article_id)
            version = current_outline(self.store, article)
            doc = version["content"]
            problems = fixable(version["report"] or {"findings": []})
            if not problems:
                raise ApiError(409, "NOTHING_TO_FIX", "Không có lỗi nào cần AI sửa")
            brief, facts, catalog_text, cached = self._context(
                article, doc["brief"]["lockedHeadings"], doc["brief"]["keywordSet"])
            status = brief.pop("competitorStatus", None)
            if status:
                yield event("status", {"message": status})
            yield event("status", {"message": "AI đang sửa lỗi dàn ý"})
            question = "\n".join([
                self._question(article, brief),
                tagged("du_lieu", json.dumps(doc["outline"], ensure_ascii=False)),
                tagged("loi", findings_text(problems)),
            ])
            answer = self.llm.json_call("outline-fix", load_prompt("planner", task="outline-fix"), cached, question, Outline, MAX_TOKENS)
            drop_faq_sections(answer)
            fill_semantic(brief, answer)
            fixed = self._doc(article, answer, brief, doc["chosenTitle"])
            yield event("status", {"message": "Đang chấm rule"})
            report = self._check(article, fixed, facts, catalog_text)
            self._save(article, fixed, report, "ai", "AI sửa lỗi dàn ý", user)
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
        brief, facts, catalog_text, _ = self._context(article, locked, incoming["brief"]["keywordSet"])
        saved = {"outline": incoming["outline"] | {"focusKeyword": article["focus_keyword"]}, "chosenTitle": incoming["chosenTitle"], "brief": brief}
        report = self._check(article, saved, facts, catalog_text)
        version = self._save(article, saved, report, "user", "Người sửa dàn ý", user)
        return {"versionId": version, "report": report}

    def ai_edit(self, article_id: int, instruction: str, index: int | None) -> dict:
        """A proposal only: nothing is saved until the user accepts it."""
        article = views.require_article(self.store, article_id)
        doc = current_outline(self.store, article)["content"]
        sections = doc["outline"]["sections"]
        if index is not None and not 0 <= index < len(sections):
            raise ApiError(400, "BAD_SECTION", "Không có mục này")
        brief, facts, catalog_text, cached = self._context(
            article, doc["brief"]["lockedHeadings"], doc["brief"]["keywordSet"])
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
            drop_faq_sections(answer)
            proposal = self._doc(article, answer, brief, doc["chosenTitle"])
        else:
            answer = self.llm.json_call("outline-edit-section", prompt, cached, "\n".join(parts), OutlineSection, 1500)
            changed = sections[:index] + [dump(answer)] + sections[index + 1:]
            proposal = {"outline": doc["outline"] | {"sections": changed}, "chosenTitle": doc["chosenTitle"], "brief": brief}
        return {"proposal": proposal, "report": self._check(article, proposal, facts, catalog_text)}

    def check(self, article_id: int, judge: bool) -> dict:
        article = views.require_article(self.store, article_id)
        version = current_outline(self.store, article)
        brief, facts, catalog_text, _ = self._context(article, version["content"]["brief"]["lockedHeadings"])
        report = self._check(article, version["content"], facts, catalog_text, judge)
        self.store.set_report(version["id"], report)
        return report
