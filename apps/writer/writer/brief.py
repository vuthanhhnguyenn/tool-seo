"""Brief lập dàn ý (đặc tả §6.2): đầu vào bài, dữ liệu đối thủ, catalog tham khảo và bộ từ khóa.

Toàn bộ chạy bằng code, không gọi AI. Lượt đối thủ bị xóa hoặc lỗi: brief vẫn dựng được và
kèm dòng trạng thái trong `competitorStatus` (ngoài hợp đồng OutlineBrief, để bước lập dàn ý
nói cho người dùng biết dàn ý chỉ dựa trên từ khóa).
"""

import re

from writer.be_client import BeError
from writer.context import render_facts, used_keywords
from writer.keywords import build_keyword_set, deaccent
from writer.sources import build_sources

CATALOG_LIMIT = 12
COMPETITOR_HEADINGS_LIMIT = 40
UNREADABLE = "Không đọc được phân tích đối thủ, dàn ý chỉ dựa trên từ khóa"
SUGGEST_PREFIXES = ("giá", "cách", "loại", "mua")


def suggest_queries(focus: str) -> list[str]:
    """Từ khóa chính và 4 tiền tố, nằm trong giới hạn của POST /search/suggest."""
    return [focus, *[f"{prefix} {focus}" for prefix in SUGGEST_PREFIXES]]


def _catalog(products: list[dict], article: dict) -> list[dict]:
    """Sản phẩm của nhóm xếp theo số từ trùng với từ khóa chính và phụ (không dấu), tối đa 12."""
    words = []
    for source in (article["focus_keyword"], *article.get("secondary", [])):
        for word in re.findall(r"[a-z0-9]+", deaccent(source)):
            if len(word) >= 3 and word not in words:
                words.append(word)

    def score(entry: dict) -> int:
        tokens = set(re.findall(r"[a-z0-9]+", deaccent(f"{entry['name']} {entry['text']}")))
        return sum(word in tokens for word in words)

    ranked = sorted(enumerate(build_sources(products)), key=lambda pair: (-score(pair[1]), pair[0]))
    return [entry for _, entry in ranked[:CATALOG_LIMIT]]


def reference(be, article: dict) -> tuple[list[dict], str, str]:
    """Catalog tham khảo [{name, text}], văn bản của nó cho bộ rule, và dữ kiện mức 3 của bài."""
    catalog = _catalog(be.products(article["group_id"]), article)
    text = "\n".join(f"{entry['name']}\n{entry['text']}" for entry in catalog)
    return catalog, text, render_facts(article, be.company())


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


def build_brief(store, be, article: dict, locked: list[str]) -> tuple[dict, list[dict], str]:
    """Dựng brief: trả về (brief theo OutlineBrief, catalog tham khảo [{name, text}], catalog_text)."""
    company = be.company()
    catalog = _catalog(be.products(article["group_id"]), article)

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
    keyword_set = build_keyword_set(article, report, suggestions, pack)

    brief = {
        "intent": article["intent"],
        "pageType": article["page_type"],
        "requiredIdeas": _required_ideas(handoff or {}),
        "paa": article["questions"],
        "secondaryKeywords": article["secondary"],
        "competitorWordCounts": _word_counts(report or {}),
        "usedFocusKeywords": used_keywords(store, article["id"]),
        "lockedHeadings": locked,
        "hasContactChannel": bool(company.get("contact")),
        "keywordSet": keyword_set,
        "competitorHeadings": _competitor_headings(report or {}),
        "facts": article.get("facts") or "",
    }
    if unreadable:
        brief["competitorStatus"] = UNREADABLE
    catalog_text = "\n".join(f"{entry['name']}\n{entry['text']}" for entry in catalog)
    return brief, catalog, catalog_text
