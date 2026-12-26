"""Dữ kiện một bài được dùng, và cách đưa chúng vào prompt."""

from collections.abc import Sequence

from writer.site_products import render_products_section
from writer.store import Store
from writer.style import is_lookup, style_lines, style_of


def safe(text: str) -> str:
    """Data inside a prompt can never open or close a tag."""
    return text.replace("<", "‹").replace(">", "›")


def tagged(tag: str, text: str) -> str:
    return f"<{tag}>\n{safe(text)}\n</{tag}>"


def excerpt_once(item: dict, shared: Sequence[str]) -> str:
    """An excerpt the shared blocks already carry word for word is only pointed at: sending it again costs, and says nothing new."""
    if any(safe(item["excerpt"]) in block for block in shared):
        return f'(đoạn trích nằm nguyên văn trong nguồn "{safe(item["title"])}" ở <tham_khao> hoặc <thong_tin_hupuna>)'
    return item["excerpt"]


def render_reference(catalog: list[dict]) -> str:
    """Catalog tham khảo (đặc tả §4): chỉ để tham khảo, không còn id để trích dẫn."""
    if not catalog:
        return "(không có sản phẩm tham khảo)"
    return "\n\n".join(f"<san_pham>\n{safe(item['name'])}\n{safe(item['text'])}\n</san_pham>" for item in catalog)


def render_facts(article: dict, company: dict, products: list[dict] = ()) -> str:
    """Dữ kiện mức 3 (đặc tả §4): facts người dùng nhập cho bài, cộng thông tin công ty."""
    lines = []
    facts = (article.get("facts") or "").strip()
    if facts:
        lines.append(f"Thông tin của Hupuna cho bài này:\n{facts}")
    if company.get("brand"):
        company_lines = [f"Thương hiệu: {company['brand']}"]
        if company.get("contact"):
            company_lines.append(f"Liên hệ: {company['contact']}")
        if company.get("deliveryAreas"):
            company_lines.append(f"Khu vực giao hàng: {', '.join(company['deliveryAreas'])}")
        lines.append("Thông tin công ty:\n" + "\n".join(company_lines))
    if (shared := (company.get("facts") or "").strip()):
        lines.append(f"Bảng giá, quy cách và chính sách của Hupuna, dùng cho mọi bài. Chỉ nêu phần đúng loại hàng của bài:\n{shared}")
    if section := render_products_section(list(products)):
        lines.append(section)
    return "\n\n".join(lines)


def used_keywords(store: Store, article_id: int) -> list[dict]:
    return [
        {"keyword": a["focus_keyword"], "url": f"/writing/{a['id']}"}
        for a in store.list_articles(None, "approved")
        if a["id"] != article_id
    ]


LAYOUTS = {"blocks": "chia khối theo intent", "mixed": "trộn đều"}


def intents_of(data: dict) -> list[str]:
    """The intents of an article or a brief, main first; data from before several intents has only `intent`."""
    return list(data.get("intents") or [data["intent"]])


def intent_line(article: dict) -> str:
    """One intent reads exactly as before; several name the layout too."""
    intents = intents_of(article)
    if len(intents) == 1:
        return intents[0]
    return f"{' + '.join(intents)}. Bố cục: {LAYOUTS[article.get('intent_layout') or 'blocks']}"


PAGE_TYPES = {
    "product": "Trang sản phẩm / Danh mục (product)",
    "blog": "Bài blog / Kiến thức (blog)",
    "rewrite": "Viết lại bài cũ (rewrite)",
}


def request_data(article: dict, brief: dict) -> str:
    page_type = article.get("page_type") or "blog"
    lines = [
        f"Từ khóa chính: {article['focus_keyword']}",
        f"Từ khóa phụ: {'; '.join(article['secondary']) or '(không có)'}",
        f"Gợi ý câu hỏi (tham khảo, không bắt buộc): {'; '.join(article['questions']) or '(không có)'}",
        f"Ý định tìm kiếm: {intent_line(article)}",
        f"Kiểu trang: {PAGE_TYPES.get(page_type, page_type)}",
        *(["Dạng bài: tra cứu"] if page_type != "product" and is_lookup(article["focus_keyword"]) else []),
        f"Ghi chú của người biên tập: {article['notes'] or '(không có)'}",
        f"Kênh liên hệ: {'có' if brief['hasContactChannel'] else 'chưa có'}",
        f"Heading bắt buộc giữ: {'; '.join(brief['lockedHeadings']) or '(không có)'}",
        style_lines(style_of(article["style"])),
    ]
    return tagged("du_lieu", "\n".join(lines))
