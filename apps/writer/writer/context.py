"""The facts one article may use, and how they are put into prompts."""

from writer.be_client import BeClient
from writer.sources import build_brief, build_sources
from writer.store import Store
from writer.style import style_lines, style_of


def safe(text: str) -> str:
    """Data inside a prompt can never open or close a tag."""
    return text.replace("<", "‹").replace(">", "›")


def tagged(tag: str, text: str) -> str:
    return f"<{tag}>\n{safe(text)}\n</{tag}>"


def render_sources(sources: list[dict]) -> str:
    return "\n".join(f'<nguon id="{s["id"]}">\n{safe(s["text"])}\n</nguon>' for s in sources) or "(không có nguồn)"


def used_keywords(store: Store, article_id: int) -> list[dict]:
    return [
        {"keyword": a["focus_keyword"], "url": f"/writing/{a['id']}"}
        for a in store.list_articles(None, "approved")
        if a["id"] != article_id
    ]


def article_context(store: Store, be: BeClient, article: dict, locked: list[str]) -> tuple[list[dict], dict, dict]:
    """Sources, outline brief and company information."""
    company = be.company()
    sources = build_sources(be.products(article["group_id"]), company)
    brief = build_brief(article, company, used_keywords(store, article["id"]), locked)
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
