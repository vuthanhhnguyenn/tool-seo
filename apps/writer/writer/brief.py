"""Brief lập dàn ý (đặc tả §6.2): đầu vào bài, dữ liệu đối thủ, tài liệu sản phẩm tham khảo và bộ từ khóa.

Toàn bộ chạy bằng code, không gọi AI. Lượt đối thủ bị xóa hoặc lỗi: brief vẫn dựng được và
kèm dòng trạng thái trong `competitorStatus` (ngoài hợp đồng OutlineBrief, để bước lập dàn ý
nói cho người dùng biết dàn ý chỉ dựa trên từ khóa).
"""

from writer.be_client import BeError
from writer.context import intents_of, render_facts, used_keywords
from writer.keywords import build_keyword_set, deaccent
from writer.knowledge import MAX_CHARS, load_knowledge
from writer.site_products import match_products, render_product

COMPETITOR_HEADINGS_LIMIT = 40
UNREADABLE = "Không đọc được phân tích đối thủ, dàn ý chỉ dựa trên từ khóa"
SUGGEST_PREFIXES = ("giá", "cách", "loại", "mua")


def suggest_queries(focus: str) -> list[str]:
    """Từ khóa chính và 4 tiền tố, nằm trong giới hạn của POST /search/suggest."""
    return [focus, *[f"{prefix} {focus}" for prefix in SUGGEST_PREFIXES]]


def reference(be, article: dict, knowledge_dir: str) -> tuple[list[dict], str, str]:
    """Tài liệu tham khảo [{name, text}], văn bản của nó cho bộ rule, và dữ kiện mức 3 của bài."""
    if article.get("page_type") == "research":
        data = article.get("research") or {}
        docs = [{"name": "web: " + s.get("title", "Nguồn web"), "text": f.get("text", "")} for s, f in zip(data.get("sources", []), data.get("facts", []))]
        return docs, "\n".join(d["text"] for d in docs), ""
    docs = load_knowledge(knowledge_dir, [article["focus_keyword"], *article["secondary"]])
    try:
        products = be.products()
        site_docs = [render_product(p) for p in match_products(products, [article["focus_keyword"], *article["secondary"]])]
    except BeError:
        site_docs = []
    remaining = max(0, MAX_CHARS - sum(len(doc["name"]) + 1 + len(doc["text"]) for doc in docs))
    trimmed = []
    for doc in site_docs:
        room = remaining - len(doc["name"]) - 1
        if room <= 0:
            break
        clipped = {**doc, "text": doc["text"][:room]}
        trimmed.append(clipped)
        remaining -= len(clipped["name"]) + 1 + len(clipped["text"])
    site_docs = trimmed
    docs.extend(site_docs)
    text = "\n".join(f"{doc['name']}\n{doc['text']}" for doc in docs)
    return docs, text, render_facts(article, be.company())


def _required_ideas(handoff: dict) -> list[dict]:
    """Ý bắt buộc (Y) từ mandatoryTopics; cơ hội (O) đi kèm để dàn ý và thẻ Brief dùng."""
    ideas = [{"id": f"Y{i}", "text": text} for i, text in enumerate(handoff.get("mandatoryTopics", []), 1)]
    ideas += [{"id": f"O{i}", "text": text} for i, text in enumerate(handoff.get("opportunities", []), 1)]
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


def build_brief(store, be, article: dict, locked: list[str], knowledge_dir: str) -> tuple[dict, list[dict], str]:
    """Dựng brief: trả về (brief theo OutlineBrief, tài liệu tham khảo [{name, text}], văn bản của chúng)."""
    company = {} if article.get("page_type") == "research" else be.company()
    docs, docs_text, _ = reference(be, article, knowledge_dir)

    handoff, report, unreadable = None, None, False
    run_id = article.get("competitor_run_id")
    if run_id:
        try:
            handoff = be.competitor_handoff(run_id)  # None khi lượt bị xóa (404) hoặc chưa có insight (409)
        except BeError:
            unreadable = True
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
        "requiredIdeas": _required_ideas(handoff or {}),
        "paa": article["questions"],
        "secondaryKeywords": article["secondary"],
        "competitorWordCounts": _word_counts(report or {}),
        "usedFocusKeywords": used_keywords(store, article["id"]),
        "lockedHeadings": locked,
        "hasContactChannel": False if article.get("page_type") == "research" else bool(company.get("contact")),
        "keywordSet": keyword_set,
        "competitorHeadings": _competitor_headings(report or {}),
        "facts": article.get("facts") or "",
        "references": [doc["name"] for doc in docs],
    }
    if unreadable:
        brief["competitorStatus"] = UNREADABLE
    return brief, docs, docs_text
