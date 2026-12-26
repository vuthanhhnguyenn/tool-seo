"""Step 13: a person approves one version; only that version can be exported."""

import json
import re
from html import escape, unescape
from urllib.parse import urlsplit

import nh3
from markdown_it import MarkdownIt

from writer import views
from writer.draft_service import current_draft, skipped
from writer.evaluation import assess
from writer.edit_service import EditService
from writer.errors import ApiError
from writer.group_repository import GroupRepository, content_hash
from writer.links import apply_links, live_links, same_topic
from writer.models import ArticleClosing, ExportPackage
from writer.outline_service import OutlineService, blocking, current_outline
from writer.outside import external_targets, is_allowed
from writer.parts import INTRO
from writer.reading import cited_sources, list_html, reading_of
from writer.targeting import apply_skip_targets
from writer.voice_cleanup import strip_invisible

# What Rank Math and the WordPress editor need; nothing carries a class, style or id. Links come only from the links the user chose.
TAGS = {"a", "h2", "h3", "p", "ul", "ol", "li", "table", "thead", "tbody", "tr", "th", "td", "strong", "em"}
_MARKDOWN = MarkdownIt("commonmark").enable("table")


MAX_CLUSTER = 8
_ANCHOR = re.compile(r'<a href="([^"]*)">')


def _clean(html: str, external: frozenset[str] = frozenset(), links: bool = True) -> str:
    """Only href survives on a link, and only http(s) or relative; outside links open in a new tab."""
    tags = TAGS if links else TAGS - {"a"}
    attrs = {"a": {"href"}} if links else {}
    clean = nh3.clean(html, tags=tags, attributes=attrs, url_schemes={"http", "https"}, link_rel=None).strip()
    return _ANCHOR.sub(
        lambda m: f'<a href="{m[1]}" target="_blank" rel="noopener">' if unescape(m[1]) in external else m[0], clean)


def _credit_html(credit: dict | None) -> str:
    """" (Ảnh: author, licence)", as open licences ask for; same text as creditHtml in embed-images.ts."""
    if not credit:
        return ""
    def link(url: str, label: str) -> str:
        if not url.startswith(("https://", "http://")):
            return escape(label)
        return f'<a href="{escape(url, quote=True)}" target="_blank" rel="nofollow noopener">{escape(label)}</a>'
    author = link(credit["sourceUrl"], credit["creator"] or credit["title"] or "nguồn")
    return f' (Ảnh: {author}, {link(credit["licenseUrl"], credit["license"])})'


# Pictures already on hupuna.com are shown 800 px wide; same number as MAX_WIDTH in embed-images.ts.
MAX_WIDTH = 800


def _figure_html(image: dict) -> str:
    url = str(image.get("publishedUrl") or image.get("referenceUrl") or "").strip()
    if not url.startswith(("https://", "http://")):
        return ""
    alt = str(image.get("alt") or "").strip()
    caption_text = str(image.get("caption") or "").strip() or alt
    width, height = image.get("publishedWidth"), image.get("publishedHeight")
    size = ""
    if image.get("publishedUrl") and width and height:
        shown = min(width, MAX_WIDTH)
        size = f' width="{shown}" height="{round(height * shown / width)}"'
    img = (
        f'<p class="has-text-align-center text-center" align="center" style="text-align: center;">'
        f'<img class="aligncenter" align="middle" src="{escape(url, quote=True)}" alt="{escape(alt, quote=True)}"{size} '
        f'style="display: block; margin: 0 auto; max-width: min(100%, {MAX_WIDTH}px); height: auto;" /></p>'
    )
    caption = (
        f'\n<p class="has-text-align-center text-center" align="center" style="text-align: center;">'
        f'<em>{escape(caption_text)}{_credit_html(image.get("credit"))}</em></p>'
        if caption_text
        else ""
    )
    return f"{img}{caption}"


def to_html(draft: dict, faq: list[dict], links: list[dict] | None = None, images: list[dict] | None = None) -> tuple[str, str]:
    """Article body (the title goes into its own field) and the FAQ block.

    Chosen links are joined into copies of the section texts here, never into the saved text.
    """
    parts = {INTRO: draft["intro"], **{i: s["text"] for i, s in enumerate(draft["sections"])}}
    safe = [l for l in links or [] if re.match(r"(https?://|/)", l["url"])]
    live = live_links(parts, safe)
    text = {i: apply_links(t, [l for l in live if l["sectionIndex"] == i]) for i, t in parts.items()}

    cover_figs: list[str] = []
    top_figs: dict[int, list[str]] = {}
    bottom_figs: dict[int, list[str]] = {}
    for img in images or []:
        if img.get("selected") is False:
            continue
        sec_idx = img.get("sectionIndex")
        if not isinstance(sec_idx, int) or sec_idx < -1:
            continue
        fig = _figure_html(img)
        if not fig:
            continue
        if sec_idx == -1:
            cover_figs.append(fig)
            continue
        bucket = top_figs if img.get("placement") == "top" else bottom_figs
        bucket.setdefault(sec_idx, []).append(fig)

    external = frozenset(l["url"] for l in live if l["kind"] == "external")
    blocks: list[str] = []
    intro_html = _clean(_MARKDOWN.render(text[INTRO]), external)
    if intro_html:
        blocks.append(intro_html)
    if cover_figs:
        blocks.extend(cover_figs)
    for i, section in enumerate(draft["sections"]):
        level = section["level"]
        parts_html = [f"<h{level}>{escape(section['heading'])}</h{level}>"]
        if i in top_figs:
            parts_html.extend(top_figs[i])
        body_html = _clean(_MARKDOWN.render(text[i]), external)
        if body_html:
            parts_html.append(body_html)
        if i in bottom_figs:
            parts_html.extend(bottom_figs[i])
        blocks.append("\n".join(parts_html))
    answers = [f"<h3>{escape(f['question'])}</h3>\n" + _MARKDOWN.render(f["answer"]) for f in faq]
    faq_html = "<h2>Câu hỏi thường gặp</h2>\n" + "\n".join(answers) if answers else ""
    # Only invisible characters go here: rewording would move the saved link positions.
    return (strip_invisible("\n".join(blocks)),
            strip_invisible(_clean(faq_html, links=False)))


def _plain(markdown: str) -> str:
    """Chữ của câu trả lời, bỏ dấu ** và gạch đầu dòng: Google hiện nguyên những gì nằm trong schema."""
    return " ".join(unescape(re.sub(r"<[^>]+>", " ", _MARKDOWN.render(markdown))).split())


def faq_schema(faq: list[dict]) -> str:
    """JSON-LD FAQPage để dán vào WordPress khi muốn (đặc tả §6.7)."""
    answered = [f for f in faq if f["answer"].strip()]
    if not answered:
        return ""
    data = {
        "@context": "https://schema.org", "@type": "FAQPage",
        "mainEntity": [
            {"@type": "Question", "name": f["question"], "acceptedAnswer": {"@type": "Answer", "text": _plain(f["answer"])}}
            for f in answered
        ],
    }
    # "<" được thoát để nội dung không đóng được thẻ script.
    body = json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")
    return f'<script type="application/ld+json">{body}</script>'


class ExportService(EditService):
    def __init__(self, store, be, llm, concurrency: int = 4, group_repository: GroupRepository | None = None):
        super().__init__(store, be, llm, concurrency)
        self.groups = group_repository or GroupRepository(store)

    def approve(self, article_id: int, version_id: int, expected_revision: int | None = None, user: str = "writer") -> None:
        article = views.require_article(self.store, article_id)
        version = current_draft(self.store, article)
        if version_id != version["id"]:
            raise ApiError(409, "NOT_LATEST", "Bài đã có bản mới hơn, hãy tải lại rồi duyệt")
        if version["content"]["incomplete"]:
            raise ApiError(409, "INCOMPLETE", "Còn mục chưa viết xong")
        group_id = self.groups.group_id_for_article(article_id)
        group = None
        if group_id:
            if expected_revision is None:
                raise ApiError(409, "REVISION_REQUIRED", "Hãy tải lại nhóm trước khi duyệt")
            group = self.groups.get_group(group_id)
            if (not group or group["revision"] != expected_revision
                    or group["selectedArticleId"] != article_id):
                raise ApiError(409, "STALE_REVISION", "Nhóm đã thay đổi, hãy tải lại rồi duyệt")
        # Chấm lại bằng code; AI chấm chỉ chạy khi người dùng bấm "Chấm kỹ (AI)".
        outline = current_outline(self.store, article)["content"]
        report = apply_skip_targets(
            self.check(article, outline, version["content"]),
            version["content"],
            article["skips"],
        )
        self.store.set_report(version["id"], report)

        def is_check_error(finding: dict) -> bool:
            return str(finding.get("message", "")).startswith("CHECK_ERROR")

        open_findings = [
            f for f in blocking(report)
            if is_check_error(f) or not skipped(f, article["skips"], version["id"], report["findings"])
        ]
        if open_findings:
            raise ApiError(409, "BLOCKED", f"Còn {len(open_findings)} lỗi cần sửa hoặc cho qua trước khi duyệt")
        if group:
            snapshot = group.get("snapshot")
            if not snapshot:
                raise ApiError(409, "SNAPSHOT_REQUIRED", "Nhóm thiếu snapshot để kiểm tra bản duyệt")
            findings = [
                finding for finding in report["findings"]
                if is_check_error(finding)
                or not skipped(finding, article["skips"], version["id"], report["findings"])
            ]
            assessment_report = {**report, "findings": findings}
            if any(finding["level"] in ("H", "B") for finding in report["findings"]) and not any(
                finding["level"] in ("H", "B") for finding in findings
            ):
                assessment_report["passed"] = True
            eligibility = assess(version["content"], snapshot, assessment_report)
            if not eligibility["eligible"]:
                raise ApiError(409, "INELIGIBLE", "Bản chưa đủ điều kiện đề xuất để duyệt")
            latest = self.store.get_article(article_id)
            if (not latest or latest["draft_version_id"] != version["id"]
                    or latest["skips"] != article["skips"]):
                raise ApiError(409, "NOT_LATEST", "Bài đã đổi trong lúc kiểm tra, hãy tải lại")
            if not self.groups.approve_article(
                article_id, version["id"], expected_revision,
                content_hash(article["skips"]), content_hash(report), user,
            ):
                raise ApiError(409, "STALE_REVISION", "Nhóm đã đổi trong lúc kiểm tra, hãy tải lại rồi duyệt")
        self.store.update_article(article_id, status="approved", approved_version_id=version["id"])

    def closing(self, article_id: int) -> ArticleClosing:
        """Nguồn đã đọc để viết bài. Không kèm "Bài viết liên quan": giao diện hupuna.com đã tự hiện mục đó."""
        article = views.require_article(self.store, article_id)
        return ArticleClosing(sources=cited_sources(reading_of(self.be, article)))

    def _same_topic_pages(self, article: dict) -> list[dict]:
        found = OutlineService(self.store, self.be, self.llm, self.knowledge_dir).idea_links(
            article["focus_keyword"], article["secondary"], article.get("source_url"))
        return [t for t in found if t["kind"] in ("post", "page")]

    def inbound(self, article: dict, slug: str) -> list[dict]:
        """Bài cũ nên trỏ về bài mới. Mỗi bài một chữ gắn link khác nhau, vì Google không thích mọi link cùng một chữ."""
        anchors = list(dict.fromkeys([article["focus_keyword"], *(k for k in article["secondary"] if 2 <= len(k.split()) <= 7)]))
        pages = [t for t in self._same_topic_pages(article) if urlsplit(t["url"]).path.strip("/").split("/")[-1] != slug]
        return [{"title": t["title"], "url": t["url"], "anchor": anchors[i % len(anchors)]} for i, t in enumerate(pages)]

    def cluster_articles(self, article: dict) -> list[dict]:
        """Bài cùng chủ đề đã viết trong tool; mỗi từ khóa một bài, ưu tiên bài đã duyệt."""
        focus = article["focus_keyword"].casefold().strip()
        found: dict[str, dict] = {}
        for other in self.store.list_articles(None, None):
            keyword = other["focus_keyword"].strip()
            key = keyword.casefold()
            if other["id"] == article["id"] or key == focus or other["status"] not in ("draft", "approved") or not same_topic(keyword, [focus]):
                continue
            approved = other["status"] == "approved"
            if key not in found or (approved and not found[key]["approved"]):
                found[key] = {"id": other["id"], "keyword": keyword, "approved": approved}
        return sorted(found.values(), key=lambda a: not a["approved"])[:MAX_CLUSTER]

    def export(self, article_id: int, external_links: str = "[]", preview: bool = False) -> ExportPackage:
        """`preview`: the version on screen, approved or not, only to be looked at."""
        article = views.require_article(self.store, article_id)
        if not preview and (article["status"] != "approved"
                            or article["approved_version_id"] != article["draft_version_id"]):
            raise ApiError(409, "NOT_APPROVED", "Hãy duyệt bản hiện tại trước khi xuất")
        version = current_draft(self.store, article)
        content = version["content"]
        if not preview and self.groups.group_id_for_article(article_id) and not self.groups.approved_for_export(
            article_id, version["id"], article["skips"], version["report"],
        ):
            raise ApiError(409, "NOT_APPROVED", "Nhóm không còn duyệt đúng phiên bản bài này")
        latest = self.store.get_article(article_id)
        if (not latest or latest["draft_version_id"] != version["id"]
                or latest["skips"] != article["skips"]):
            raise ApiError(409, "NOT_APPROVED", "Bài đã đổi trong lúc chuẩn bị xuất")
        draft = content["draft"]
        parts = {INTRO: draft["intro"], **{i: section["text"] for i, section in enumerate(draft["sections"])}}
        links = live_links(parts, content.get("links", []))
        allowed_external = {target.url for target in external_targets(external_links)}
        if any(link.get("kind") == "external" and not is_allowed(link["url"], allowed_external, article) for link in links):
            raise ApiError(409, "LINK_TARGET_STALE", "Link ngoài không còn được phép. Hãy gỡ link rồi duyệt lại.")
        selected_images = [image for image in article["images"] if image.get("selected", True) and not image.get("pending")]
        html, faq_html = to_html(draft, content["faq"], links, images=selected_images)
        closing = self.closing(article_id).model_dump()
        h1 = (draft.get("h1") or "").strip() or draft["title"]
        return ExportPackage.model_validate({
            "title": draft["title"], "h1": h1, "meta": draft["meta"], "slug": draft["slug"],
            "focusKeyword": draft["focusKeyword"], "secondaryKeywords": article["secondary"],
            "html": html, "faq": content["faq"], "faqHtml": faq_html, "faqSchema": faq_schema(content["faq"]),
            "sourcesHtml": list_html("Nguồn tham khảo", closing["sources"], outside=True),
            "images": selected_images,
            "inbound": self.inbound(article, draft["slug"]), "cluster": self.cluster_articles(article),
        })
