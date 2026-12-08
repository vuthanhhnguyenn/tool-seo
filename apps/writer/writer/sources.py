"""Catalog sản phẩm của nhóm: tài liệu tham khảo, không còn id để trích dẫn (đặc tả §4, §6.2)."""

import html
import re

MAX_PRODUCTS = 40
DESCRIPTION_CHARS = 400
LEGACY_DESCRIPTION_CHARS = 600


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


def legacy_sources(products: list[dict], company: dict) -> list[dict]:
    """Nguồn dạng cũ (id SP-x, CTY) cho các route và vòng chấm chưa sang brief v2; bỏ khi viết lại xong."""
    sources = []
    for p in sorted(products, key=lambda p: p["id"])[:MAX_PRODUCTS]:
        sources.append({
            "id": f"SP-{p['id']}",
            "text": "\n".join([_plain(p["name"]), *_product_lines(p, LEGACY_DESCRIPTION_CHARS)]),
            "internal": True,
        })
    if company.get("brand"):
        lines = [f"Thương hiệu: {company['brand']}"]
        if company.get("contact"):
            lines.append(f"Liên hệ: {company['contact']}")
        sources.append({"id": "CTY", "text": "\n".join(lines), "internal": True})
    return sources
