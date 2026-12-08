"""Dữ kiện một bài được dùng, và cách đưa chúng vào prompt."""

from writer.be_client import BeClient
from writer.sources import legacy_sources
from writer.store import Store
from writer.style import style_lines, style_of


def safe(text: str) -> str:
    """Data inside a prompt can never open or close a tag."""
    return text.replace("<", "‹").replace(">", "›")


def tagged(tag: str, text: str) -> str:
    return f"<{tag}>\n{safe(text)}\n</{tag}>"


def render_sources(sources: list[dict]) -> str:
    return "\n".join(f'<nguon id="{s["id"]}">\n{safe(s["text"])}\n</nguon>' for s in sources) or "(không có nguồn)"


def render_reference(catalog: list[dict]) -> str:
    """Catalog tham khảo (đặc tả §4): chỉ để tham khảo, không còn id để trích dẫn."""
    if not catalog:
        return "(không có sản phẩm tham khảo)"
    return "\n\n".join(f"<san_pham>\n{safe(item['name'])}\n{safe(item['text'])}\n</san_pham>" for item in catalog)


def render_facts(article: dict, company: dict) -> str:
    """Dữ kiện mức 3 (đặc tả §4): facts người dùng nhập cho bài, cộng thông tin công ty."""
    lines = []
    facts = (article.get("facts") or "").strip()
    if facts:
        lines.append(f"Thông tin của Hupuna cho bài này:\n{facts}")
    if company.get("brand"):
        company_lines = [f"Thương hiệu: {company['brand']}"]
        if company.get("contact"):
            company_lines.append(f"Liên hệ: {company['contact']}")
        lines.append("Thông tin công ty:\n" + "\n".join(company_lines))
    return "\n\n".join(lines)


def used_keywords(store: Store, article_id: int) -> list[dict]:
    return [
        {"keyword": a["focus_keyword"], "url": f"/writing/{a['id']}"}
        for a in store.list_articles(None, "approved")
        if a["id"] != article_id
    ]


def article_context(store: Store, be: BeClient, article: dict, locked: list[str]) -> tuple[list[dict], dict, dict]:
    """Nguồn và brief dạng cũ cho các vòng chưa sang brief v2 (viết song song, rà cả bài)."""
    company = be.company()
    sources = legacy_sources(be.products(article["group_id"]), company)
    brief = {
        "intent": article["intent"],
        "pageType": article["page_type"],
        "requiredIdeas": [],
        "paa": article["questions"],
        "secondaryKeywords": article["secondary"],
        "competitorWordCounts": [],
        "usedFocusKeywords": used_keywords(store, article["id"]),
        "lockedHeadings": locked,
        "hasContactChannel": bool(company.get("contact")),
    }
    return sources, brief, company


def request_data(article: dict, brief: dict) -> str:
    lines = [
        f"Từ khóa chính: {article['focus_keyword']}",
        f"Từ khóa phụ: {'; '.join(article['secondary']) or '(không có)'}",
        f"Câu hỏi khách hay hỏi: {'; '.join(article['questions']) or '(không có)'}",
        f"Ý định tìm kiếm: {article['intent']}",
        f"Kiểu trang: {article['page_type']}",
        f"Ghi chú: {article['notes'] or '(không có)'}",
        f"Kênh liên hệ: {'có' if brief['hasContactChannel'] else 'chưa có'}",
        f"Heading bắt buộc giữ: {'; '.join(brief['lockedHeadings']) or '(không có)'}",
        style_lines(style_of(article["style"])),
    ]
    return tagged("du_lieu", "\n".join(lines))
