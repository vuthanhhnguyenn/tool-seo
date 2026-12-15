"""Match and render real products from Hupuna's catalog."""

import re

from writer.knowledge import fold


def match_products(products: list[dict], keywords: list[str], limit: int = 3) -> list[dict]:
    terms = [word for keyword in keywords for word in fold(keyword).split() if len(word) >= 2]
    if not terms or limit <= 0:
        return []
    # A one-word query is allowed to match once; multi-word queries need two hits.
    threshold = 1 if len(terms) == 1 else 2
    matches = []
    for product in products:
        name = str(product.get("name") or "")
        folded_name = fold(name)
        score = sum(bool(re.search(rf"(?<!\w){re.escape(term)}(?!\w)", folded_name)) for term in terms)
        if score >= threshold:
            matches.append((score, len(folded_name), name, product))
    matches.sort(key=lambda item: (-item[0], item[1], fold(item[2])))
    return [item[3] for item in matches[:limit]]


def _same_topic(keyword: str, focus: str) -> bool:
    """Equal, or one contains the other as whole words."""
    a, b = f" {fold(keyword)} ", f" {fold(focus)} "
    return a.strip() != "" and b.strip() != "" and (a in b or b in a)


def select_products(products: list[dict], keywords: list[str], product_ids: list[int] | None, limit: int = 3) -> list[dict]:
    """The products an article may use: the user's own list, else focus keyword matches, then name matches."""
    if product_ids is not None:
        by_id = {p.get("id"): p for p in products}
        return [by_id[i] for i in product_ids if i in by_id]
    main = keywords[0] if keywords else ""
    by_focus = sorted(
        (p for p in products if p.get("focusKeyword") and _same_topic(main, str(p["focusKeyword"]))),
        key=lambda p: p.get("id") or 0,
    )
    chosen: list[dict] = []
    for product in [*by_focus, *match_products(products, keywords, limit)]:
        if not any(product is other for other in chosen):
            chosen.append(product)
    return chosen[:limit]


def render_product(product: dict) -> dict:
    name = str(product.get("name") or "")
    url = str(product.get("url") or "")
    attrs = product.get("attributes") or {}
    rendered_attrs = []
    if isinstance(attrs, dict):
        for key, value in attrs.items():
            values = value if isinstance(value, list) else [value]
            rendered_attrs.append(f"{key}: {', '.join(str(v) for v in values)}")
    elif isinstance(attrs, list):
        for attr in attrs:
            if isinstance(attr, dict):
                key = attr.get("name", "")
                values = attr.get("values", [])
                values = values if isinstance(values, list) else [values]
                rendered_attrs.append(f"{key}: {', '.join(str(v) for v in values)}")
    description = str(product.get("description") or "")[:1500]
    text = f"Tên: {name}\nURL: {url}\nThuộc tính: {'; '.join(rendered_attrs)}\nMô tả: {description}"
    return {"name": f"website: {name}", "text": text}
