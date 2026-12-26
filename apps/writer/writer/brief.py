"""Brief lập dàn ý (đặc tả §6.2): đầu vào bài, dữ liệu đối thủ, tài liệu sản phẩm tham khảo và bộ từ khóa.

Toàn bộ chạy bằng code, không gọi AI. Lượt đối thủ bị xóa hoặc lỗi: brief vẫn dựng được và
kèm dòng trạng thái trong `competitorStatus` (ngoài hợp đồng OutlineBrief, để bước lập dàn ý
nói cho người dùng biết dàn ý chỉ dựa trên từ khóa).
"""

from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel

from writer.be_client import BeError
from writer.context import intents_of, render_facts, used_keywords
from writer.keywords import build_keyword_set, deaccent, product_name
from writer.knowledge import MAX_CHARS, load_knowledge
from writer.product_notes import DOC_NAME as NOTES_NAME, confirmed_sells, notes_for, notes_text
from writer.product_profile import STATUS_NAME, family_doc, priced_products, status_text
from writer.research_service import evidence_snapshot, fact_text_supported
from writer.site_products import render_product_doc, selected_products
from writer.templates import SHEET_DOC, sheets_for, sheets_text
from writer.term_sense import sense_doc

COMPETITOR_HEADINGS_LIMIT = 40
UNREADABLE = "Không đọc được phân tích đối thủ, dàn ý chỉ dựa trên từ khóa"
SUGGEST_PREFIXES = ("giá", "cách", "loại", "mua")


class _HandoffModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class _HandoffPriority(_HandoffModel):
    topic: str
    priority: Literal["high", "medium", "low"]
    reason: str
    evidence_urls: list[str]


class _HandoffSource(_HandoffModel):
    url: str
    title: str | None


class CompetitorOutlineHandoff(_HandoffModel):
    """Python mirror of the existing shared competitor outline handoff."""

    cluster_id: int | None
    cluster_name: str
    intent: Literal["informational", "commercial", "transactional", "navigational"] | None
    focus_keyword: str
    secondary_keywords: list[str]
    mandatory_topics: list[str]
    missing_topics: list[str]
    opportunities: list[str]
    suggested_h2_h3: list[str]
    evidence_urls: list[str]
    priorities: list[_HandoffPriority]
    sources: list[_HandoffSource]

    @model_validator(mode="after")
    def _valid_handoff_urls(self):
        urls = [*self.evidence_urls, *(source.url for source in self.sources)]
        urls.extend(url for priority in self.priorities for url in priority.evidence_urls)
        if (self.cluster_id is not None and self.cluster_id <= 0) or any(not _is_http_url(value) for value in urls):
            raise ValueError("competitor evidence URL must be HTTP(S)")
        return self


def _is_http_url(value: str) -> bool:
    try:
        parsed = urlsplit(value)
        return parsed.scheme.lower() in ("http", "https") and bool(parsed.hostname) and not parsed.username and not parsed.password
    except ValueError:
        return False


def suggest_queries(focus: str) -> list[str]:
    """Từ khóa chính và 4 tiền tố, nằm trong giới hạn của POST /search/suggest."""
    name = product_name(focus)
    return list(dict.fromkeys([focus, name, *[f"{prefix} {name}" for prefix in SUGGEST_PREFIXES]]))


def reference(be, article: dict, knowledge_dir: str, store=None) -> tuple[list[dict], str, str]:
    """Tài liệu tham khảo [{name, text}], văn bản của nó cho bộ rule, và dữ kiện mức 3 của bài."""
    if article.get("research_mode"):
        data = article.get("research") or {}
        evidence = {record["id"]: record for record in evidence_snapshot(article)}
        docs = []
        for fact in data.get("facts", []):
            if not isinstance(fact, dict):
                continue
            source_url = fact.get("sourceUrl", "")
            record = evidence.get(fact.get("evidenceId"))
            verified = bool(
                record
                and record.get("url") == source_url
                and fact_text_supported(fact.get("text", ""), record.get("excerpt", ""))
            )
            if not verified:
                continue
            text = fact.get("text", "") + "\nTrích nguyên văn từ nguồn đã đọc:\n" + record["excerpt"]
            docs.append({"name": f"web [{record['id']}]: {record['title']}", "text": text, "evidenceId": record["id"]})
        return docs, "\n".join(d["text"] for d in docs), ""
    notes = notes_for(store, article["focus_keyword"])
    knowledge = load_knowledge(knowledge_dir, [article["focus_keyword"], *article["secondary"]])
    products = selected_products(be, article)
    remaining = max(0, MAX_CHARS - sum(len(doc["name"]) + 1 + len(doc["text"]) for doc in knowledge))
    docs = []
    for doc in map(render_product_doc, products):
        room = remaining - len(doc["name"]) - 1
        if room <= 0:
            break
        doc = {**doc, "text": doc["text"][:room]}
        docs.append(doc)
        remaining -= len(doc["name"]) + 1 + len(doc["text"])
    try:
        family = family_doc(be.products(), article["focus_keyword"]) if article.get("product_ids") is None else None
    except BeError:
        family = None
    if family:
        docs.insert(0, family)
    # Sản phẩm thật trên website đứng trước file tay: nguồn đọc trước là nguồn AI lấy số.
    docs += knowledge
    confirmed = {"name": NOTES_NAME, "text": notes_text(notes)} if notes else None
    text = "\n".join(f"{doc['name']}\n{doc['text']}" for doc in ([confirmed] if confirmed else []) + docs)
    # Không vào `text`: tóm tắt bài cũ giúp hiểu từ khóa, không phải căn cứ cho số liệu hay cam kết.
    if sense := sense_doc(be, article["focus_keyword"]):
        docs.insert(0, sense)
    try:
        if status := status_text(be.products(), article["focus_keyword"], confirmed_sells(notes, article["focus_keyword"])):
            docs.insert(0, {"name": STATUS_NAME, "text": status})
    except BeError:
        pass
    # Không vào `text`: phiếu nói cần nêu thông số nào, không phải số liệu của sản phẩm.
    if found := sheets_for(store, article["focus_keyword"]):
        docs.insert(0, {"name": SHEET_DOC, "text": sheets_text(found)})
    if confirmed:
        docs.insert(0, confirmed)
    facts = render_facts(article, be.company(), priced_products(be, article))
    # Bộ luật chỉ cho nêu giá và cam kết có trong dữ kiện, nên điều người dùng xác nhận cũng phải nằm ở đó.
    return docs, text, "\n\n".join(filter(None, [facts, confirmed["text"] if confirmed else ""]))


def _required_ideas(handoff: CompetitorOutlineHandoff | None) -> list[dict]:
    """Ý bắt buộc (Y) từ mandatoryTopics; cơ hội (O) đi kèm để dàn ý và thẻ Brief dùng."""
    ideas = [{"id": f"Y{i}", "text": text} for i, text in enumerate(handoff.mandatory_topics if handoff else [], 1)]
    ideas += [{"id": f"O{i}", "text": text} for i, text in enumerate(handoff.opportunities if handoff else [], 1)]
    return ideas


def _competitor_headings(report: dict) -> list[str]:
    """Tối đa 40 heading H2/H3 của các trang top, bỏ trùng sau khi bỏ dấu."""
    seen, headings = set(), []
    for section in report.get("sections", []):
        if section.get("tag") not in ("h2", "h3"):
            continue
        text = " ".join(section.get("text", "").split())
        key = " ".join(deaccent(text).split())
        if not text or key in seen:
            continue
        seen.add(key)
        headings.append(text)
        if len(headings) == COMPETITOR_HEADINGS_LIMIT:
            break
    return headings


def _word_counts(report: dict) -> list[int]:
    return [page["wordCount"] for page in report.get("pages", []) if page.get("wordCount")]


def build_brief(store, be, article: dict, locked: list[str], knowledge_dir: str, company: dict | None = None) -> tuple[dict, list[dict], str, CompetitorOutlineHandoff | None]:
    """Trả brief, tài liệu tham khảo, văn bản tài liệu và handoff đối thủ đã kiểm schema."""
    company = {} if article.get("research_mode") else (company if company is not None else be.company())
    docs, docs_text, _ = reference(be, article, knowledge_dir, store)

    handoff, report, unreadable = None, None, False
    run_id = article.get("competitor_run_id")
    if run_id:
        try:
            raw_handoff = be.competitor_handoff(run_id)  # None khi lượt bị xóa (404) hoặc chưa có insight (409)
            handoff = CompetitorOutlineHandoff.model_validate(raw_handoff) if raw_handoff is not None else None
        except BeError:
            unreadable = True
        except ValueError:
            unreadable = True
            handoff = None
        if not unreadable:
            try:
                report = be.competitor_report(run_id)
            except BeError:
                report = None
            if handoff is None and report is None:
                unreadable = True

    suggestions = be.suggest(suggest_queries(article["focus_keyword"]))
    pack = be.competitor_semantic(run_id) if run_id and not unreadable else None
    keyword_set = build_keyword_set(article, report, suggestions, pack, company.get("competitors") or [])

    brief = {
        "intent": article["intent"],
        "intents": intents_of(article),
        "intentLayout": article.get("intent_layout") or "blocks",
        "pageType": article["page_type"],
        "requiredIdeas": _required_ideas(handoff),
        "paa": article["questions"],
        "secondaryKeywords": article["secondary"],
        "competitorWordCounts": _word_counts(report or {}),
        "usedFocusKeywords": used_keywords(store, article["id"]),
        "lockedHeadings": locked,
        "hasContactChannel": False if article.get("research_mode") else bool(company.get("contact")),
        "keywordSet": keyword_set,
        "competitorHeadings": _competitor_headings(report or {}),
        "facts": article.get("facts") or "",
        "references": [doc["name"] for doc in docs],
    }
    if unreadable:
        brief["competitorStatus"] = UNREADABLE
    return brief, docs, docs_text, handoff
