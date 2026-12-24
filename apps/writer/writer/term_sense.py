"""Cách hiểu từ khóa: các bài trên website nói về chính vật trong từ khóa, để AI không đoán nghĩa theo mặt chữ."""

import re

from writer.be_client import BeError
from writer.keywords import product_name
from writer.knowledge import fold
from writer.site_products import bare_name

DOC_NAME = "cách hiểu từ khóa (bài trên website)"
MAX_PAGES = 3


def _names(keyword: str) -> list[str]:
    """ "khay carton lạnh" → chính nó, rồi "carton lạnh": bớt chữ đầu tới khi còn hai chữ."""
    words = fold(bare_name(product_name(" ".join(keyword.split())))).split()
    return [" ".join(words[start:]) for start in range(max(1, len(words) - 1))]


def sense_doc(be, keyword: str) -> dict | None:
    """Tên và tóm tắt vài bài gọi đúng tên vật; None khi website chưa có bài nào."""
    names = _names(keyword)
    try:
        pages = [p for p in be.term_pages(names) if p.get("kind") in ("post", "page") and p.get("summary")]
    except BeError:
        return None
    found: dict[str, dict] = {}
    for name in names:
        for page in pages:
            title = " ".join(re.findall(r"\w+", fold(page["title"])))
            if len(name.split()) >= 2 and re.search(rf"\b{re.escape(name)}\b", title):
                found.setdefault(page["url"], page)
    if not found:
        return None
    lines = [f"- {page['title']}: {page['summary']}" for page in list(found.values())[:MAX_PAGES]]
    return {"name": DOC_NAME, "text": "Bài cũ, có thể sai và chưa ai xác nhận. Chỉ là gợi ý để hiểu vật trong từ khóa; trái với điều người dùng xác nhận, danh mục hoặc tài liệu nội bộ thì bỏ. Không lấy lời quảng cáo hay số liệu.\n" + "\n".join(lines)}
