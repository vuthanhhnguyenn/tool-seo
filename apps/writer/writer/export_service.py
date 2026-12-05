"""Step 13: a person approves one version; only that version can be exported."""

from html import escape

import nh3
from markdown_it import MarkdownIt
from pydantic import Field

from writer import views
from writer.context import tagged
from writer.draft_service import current_draft
from writer.edit_service import EditService, same_finding
from writer.errors import ApiError
from writer.llm import LlmError
from writer.models import Camel, ExportPackage, ImageIdea
from writer.outline_service import blocking, current_outline, dump
from writer.prompts import load_prompt

# What Rank Math and the WordPress editor need; nothing carries a class, style, id or link.
TAGS = {"h2", "h3", "p", "ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td", "strong", "em"}
_MARKDOWN = MarkdownIt("commonmark").enable("table")


class ImageList(Camel):
    images: list[ImageIdea] = Field(min_length=3, max_length=6)


def _clean(html: str) -> str:
    return nh3.clean(html, tags=TAGS, attributes={}, link_rel=None).strip()


def to_html(draft: dict, faq: list[dict]) -> tuple[str, str]:
    """Article body (the title goes into its own field) and the FAQ block."""
    blocks = [_MARKDOWN.render(draft["intro"])]
    for section in draft["sections"]:
        level = section["level"]
        blocks.append(f"<h{level}>{escape(section['heading'])}</h{level}>\n" + _MARKDOWN.render(section["text"]))
    answers = [f"<h3>{escape(f['question'])}</h3>\n" + _MARKDOWN.render(f["answer"]) for f in faq]
    return _clean("\n".join(blocks)), _clean("\n".join(answers))


class ExportService(EditService):
    def approve(self, article_id: int, version_id: int) -> None:
        article = views.require_article(self.store, article_id)
        version = current_draft(self.store, article)
        if version_id != version["id"]:
            raise ApiError(409, "NOT_LATEST", "Bài đã có bản mới hơn, hãy tải lại rồi duyệt")
        if version["content"]["incomplete"]:
            raise ApiError(409, "INCOMPLETE", "Còn mục chưa viết xong")
        report = version["report"]
        if not (report and report.get("judged")):
            outline = current_outline(self.store, article)["content"]
            sources, _, _ = self._facts(article, outline)
            report = self.check(outline, version["content"], sources, True, force=True)
            self.store.set_report(version["id"], report)
        if any(f["message"].startswith("CHECK_ERROR") for f in report["findings"]):
            raise ApiError(409, "JUDGE_FAILED", "AI chấm bài đang lỗi, hãy duyệt lại sau")
        open_findings = [
            f for f in blocking(report)
            if f["level"] == "H" or not any(same_finding(f, s["ruleId"], s["quote"]) for s in article["skips"])
        ]
        if open_findings:
            raise ApiError(409, "BLOCKED", f"Còn {len(open_findings)} lỗi cần sửa hoặc bỏ qua trước khi duyệt")
        self.store.update_article(article_id, status="approved", approved_version_id=version["id"])

    def export(self, article_id: int) -> ExportPackage:
        article = views.require_article(self.store, article_id)
        if article["status"] != "approved" or article["approved_version_id"] != article["draft_version_id"]:
            raise ApiError(409, "NOT_APPROVED", "Hãy duyệt bản hiện tại trước khi xuất")
        content = current_draft(self.store, article)["content"]
        draft = content["draft"]
        html, faq_html = to_html(draft, content["faq"])
        return ExportPackage.model_validate({
            "title": draft["title"], "meta": draft["meta"], "slug": draft["slug"],
            "focusKeyword": draft["focusKeyword"], "secondaryKeywords": article["secondary"],
            "html": html, "faq": content["faq"], "faqHtml": faq_html, "images": article["images"],
        })

    def suggest_images(self, article_id: int) -> None:
        article = views.require_article(self.store, article_id)
        draft = current_draft(self.store, article)["content"]["draft"]
        outline = current_outline(self.store, article)["content"]
        _, _, cached = self._facts(article, outline)
        lines = [f"Từ khóa chính: {draft['focusKeyword']}", f"Tiêu đề: {draft['title']}",
                 "Các mục: " + " | ".join(s["heading"] for s in draft["sections"])]
        try:
            got = self.llm.json_call("images", load_prompt("writer", task="images"), cached, tagged("du_lieu", "\n".join(lines)), ImageList, 800)
        except LlmError as error:
            raise ApiError(502, "AI_FAILED", str(error)) from error
        self.store.update_article(article_id, images=[dump(i) for i in got.images])
