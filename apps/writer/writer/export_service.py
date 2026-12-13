"""Step 13: a person approves one version; only that version can be exported."""

import json
import re
from html import escape, unescape

import nh3
from markdown_it import MarkdownIt
from pydantic import Field

from writer import views
from writer.context import tagged
from writer.draft_service import current_draft, skipped
from writer.edit_service import EditService
from writer.errors import ApiError
from writer.links import apply_links, live_links
from writer.llm import LlmError
from writer.models import Camel, ExportPackage, ImageIdea
from writer.outline_service import blocking, current_outline, dump
from writer.parts import INTRO
from writer.prompts import load_prompt
from writer.targeting import apply_skip_targets

# What Rank Math and the WordPress editor need; nothing carries a class, style or id. Links come only from the links the user chose.
TAGS = {"a", "h2", "h3", "p", "ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td", "strong", "em"}
_MARKDOWN = MarkdownIt("commonmark").enable("table")


class ImageList(Camel):
    images: list[ImageIdea] = Field(min_length=3, max_length=6)


_ANCHOR = re.compile(r'<a href="([^"]*)">')


def _clean(html: str, external: frozenset[str] = frozenset(), links: bool = True) -> str:
    """Only href survives on a link, and only http(s) or relative; outside links open in a new tab."""
    tags = TAGS if links else TAGS - {"a"}
    clean = nh3.clean(html, tags=tags, attributes={"a": {"href"}}, url_schemes={"http", "https"}, link_rel=None).strip()
    return _ANCHOR.sub(
        lambda m: f'<a href="{m[1]}" target="_blank" rel="noopener">' if unescape(m[1]) in external else m[0], clean)


def to_html(draft: dict, faq: list[dict], links: list[dict] | None = None) -> tuple[str, str]:
    """Article body (the title goes into its own field) and the FAQ block.

    Chosen links are joined into copies of the section texts here, never into the saved text.
    """
    parts = {INTRO: draft["intro"], **{i: s["text"] for i, s in enumerate(draft["sections"])}}
    safe = [l for l in links or [] if re.match(r"(https?://|/)", l["url"])]
    live = live_links(parts, safe)
    text = {i: apply_links(t, [l for l in live if l["sectionIndex"] == i]) for i, t in parts.items()}
    blocks = [_MARKDOWN.render(text[INTRO])]
    for i, section in enumerate(draft["sections"]):
        level = section["level"]
        blocks.append(f"<h{level}>{escape(section['heading'])}</h{level}>\n" + _MARKDOWN.render(text[i]))
    answers = [f"<h3>{escape(f['question'])}</h3>\n" + _MARKDOWN.render(f["answer"]) for f in faq]
    external = frozenset(l["url"] for l in live if l["kind"] == "external")
    return _clean("\n".join(blocks), external), _clean("\n".join(answers), links=False)


def faq_schema(faq: list[dict]) -> str:
    """JSON-LD FAQPage để dán vào WordPress khi muốn (đặc tả §6.7)."""
    answered = [f for f in faq if f["answer"].strip()]
    if not answered:
        return ""
    data = {
        "@context": "https://schema.org", "@type": "FAQPage",
        "mainEntity": [
            {"@type": "Question", "name": f["question"], "acceptedAnswer": {"@type": "Answer", "text": f["answer"]}}
            for f in answered
        ],
    }
    # "<" được thoát để nội dung không đóng được thẻ script.
    body = json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")
    return f'<script type="application/ld+json">{body}</script>'


class ExportService(EditService):
    def approve(self, article_id: int, version_id: int) -> None:
        article = views.require_article(self.store, article_id)
        version = current_draft(self.store, article)
        if version_id != version["id"]:
            raise ApiError(409, "NOT_LATEST", "Bài đã có bản mới hơn, hãy tải lại rồi duyệt")
        if version["content"]["incomplete"]:
            raise ApiError(409, "INCOMPLETE", "Còn mục chưa viết xong")
        # Chấm lại bằng code; AI chấm chỉ chạy khi người dùng bấm "Chấm kỹ (AI)".
        outline = current_outline(self.store, article)["content"]
        report = apply_skip_targets(
            self.check(article, outline, version["content"]),
            version["content"],
            article["skips"],
        )
        self.store.set_report(version["id"], report)
        open_findings = [
            f for f in blocking(report)
            if not skipped(f, article["skips"], version["id"], report["findings"])
        ]
        if open_findings:
            raise ApiError(409, "BLOCKED", f"Còn {len(open_findings)} lỗi cần sửa hoặc cho qua trước khi duyệt")
        self.store.update_article(article_id, status="approved", approved_version_id=version["id"])

    def export(self, article_id: int) -> ExportPackage:
        article = views.require_article(self.store, article_id)
        if article["status"] != "approved" or article["approved_version_id"] != article["draft_version_id"]:
            raise ApiError(409, "NOT_APPROVED", "Hãy duyệt bản hiện tại trước khi xuất")
        content = current_draft(self.store, article)["content"]
        draft = content["draft"]
        html, faq_html = to_html(draft, content["faq"], content.get("links", []))
        h1 = (draft.get("h1") or "").strip() or draft["title"]
        return ExportPackage.model_validate({
            "title": draft["title"], "h1": h1, "meta": draft["meta"], "slug": draft["slug"],
            "focusKeyword": draft["focusKeyword"], "secondaryKeywords": article["secondary"],
            "html": html, "faq": content["faq"], "faqHtml": faq_html, "faqSchema": faq_schema(content["faq"]),
            "images": article["images"],
        })

    def suggest_images(self, article_id: int) -> None:
        article = views.require_article(self.store, article_id)
        draft = current_draft(self.store, article)["content"]["draft"]
        outline = current_outline(self.store, article)["content"]
        cached = self._cached(article, outline)
        lines = [f"Từ khóa chính: {draft['focusKeyword']}", f"Tiêu đề: {draft['title']}",
                 "Các mục: " + " | ".join(s["heading"] for s in draft["sections"])]
        try:
            got = self.llm.json_call("images", load_prompt("writer", task="images"), cached, tagged("du_lieu", "\n".join(lines)), ImageList, 800)
        except LlmError as error:
            raise ApiError(502, "AI_FAILED", str(error)) from error
        self.store.update_article(article_id, images=[dump(i) for i in got.images])
