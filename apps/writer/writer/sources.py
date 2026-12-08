"""Catalog sản phẩm của nhóm: tài liệu tham khảo, không còn id để trích dẫn (đặc tả §4, §6.2)."""

import html
import re

DESCRIPTION_CHARS = 400


def _plain(text: str) -> str:
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", text)).split())


def _product_lines(product: dict, description_chars: int) -> list[str]:
    """Thuộc tính và mô tả đã làm sạch; tên sản phẩm để riêng."""
    lines = [f"{a['name']}: {', '.join(a['values'])}" for a in product.get("attributes", [])]
    description = _plain(product.get("description", ""))[:description_chars]
    if description:
        lines.append(description)
    return lines


def build_sources(products: list[dict]) -> list[dict]:
    """Catalog tham khảo [{name, text}]: mọi sản phẩm của nhóm, mô tả cắt 400 ký tự, không có id."""
    return [
        {"name": _plain(p["name"]), "text": "\n".join(_product_lines(p, DESCRIPTION_CHARS))}
        for p in products
    ]
