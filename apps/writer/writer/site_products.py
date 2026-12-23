"""Match and render real products from Hupuna's catalog."""

import re
from decimal import Decimal, InvalidOperation

from writer.be_client import BeError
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


PRODUCT_LIMIT = 4000
SPEC_LIMIT = 1200
_SPEC_ROW = re.compile(r"^\s*[^|\[]{2,40}\s\|\s*\S")
_PRICE_ROW = re.compile(r"^\s*(?:đơn\s+)?giá\b|\d\s*(?:đ|vnđ|₫)(?!\w)|\|\s*giá\b", re.IGNORECASE)
_AMOUNT = re.compile(r"\d{1,3}(?:[.,]\d{3})+\s*(?:đ|vnđ|₫)(?!\w)", re.IGNORECASE)
PRICE_ROWS = 24


def _attribute_text(attrs) -> str:
    """"Khổ: 40x30; Lớp: 3, 5" from the dict or list shape a product may carry."""
    pairs = attrs.items() if isinstance(attrs, dict) else (
        (a.get("name", ""), a.get("values", [])) for a in attrs or [] if isinstance(a, dict))
    rendered = []
    for key, value in pairs:
        values = value if isinstance(value, list) else [value]
        rendered.append(f"{key}: {', '.join(str(v) for v in values)}")
    return "; ".join(rendered)


def _price_text(price) -> str:
    try:
        amount = Decimal(str(price))
    except InvalidOperation:
        return ""
    if amount <= 0:
        return ""
    text = f"{amount:,.0f}" if amount == amount.to_integral() else f"{amount:,.2f}"
    return text.replace(",", "\x00").replace(".", ",").replace("\x00", ".") + "đ"


def _price_table(description) -> list[str]:
    """The rows of the product page's price tables, each with the header row that says what the price is for."""
    rows, header = [], ""
    for line in map(str.strip, str(description or "").splitlines()):
        if "|" not in line:
            header = ""
        elif not _AMOUNT.search(line):
            header = line
        else:
            if header:
                rows.append(header)
                header = ""
            rows.append(line)
    return rows[:PRICE_ROWS]


def render_products_section(products: list[dict]) -> str:
    """The "Sản phẩm trên website" block of the Hupuna facts: only name, URL, price and the
    page's own price table, which the writer may cite.

    Specs and descriptions stay in the reference, so site copy never backs a commitment."""
    if not products:
        return ""
    synced = max((str(p.get("syncedAt") or "")[:10] for p in products), default="")
    when = f" (đồng bộ ngày {synced[8:10]}/{synced[5:7]}/{synced[:4]})" if len(synced) == 10 else ""
    lines = [f"Sản phẩm trên website Hupuna{when}:"]
    for product in products:
        lines += [f"- Tên: {product.get('name') or ''}", f"  URL: {product.get('url') or ''}"]
        if price := _price_text(product.get("price")):
            lines.append(f"  Giá: {price}")
        if table := _price_table(product.get("description")):
            lines += ["  Bảng giá tham khảo theo quy cách (giá chỉ đúng cho dòng của nó):", *(f"  {row}" for row in table)]
    return "\n".join(lines)


def render_product_doc(product: dict) -> dict:
    """A product as a reference document (level 2): specs and description, never the price.

    Only the description is cut, at a line, so a table row is never split."""
    head = [f"Tên: {product.get('name') or ''}", f"URL: {product.get('url') or ''}"]
    if attributes := _attribute_text(product.get("attributes")):
        head.append(f"Quy cách: {attributes}")
    if short := str(product.get("shortDescription") or "").strip():
        head.append(f"Tóm tắt: {short}")
    lines = [line for line in str(product.get("description") or "").splitlines() if line.strip()]
    # Bảng thông số của trang sản phẩm đứng đầu, để số của file tay không lấn át số trên website.
    specs, size = [], 0
    for line in lines:
        if _SPEC_ROW.match(line) and not _PRICE_ROW.search(line) and size + len(line) <= SPEC_LIMIT:
            specs.append(line.strip())
            size += len(line)
    if specs:
        head += ["Bảng thông số trên trang sản phẩm (dùng trước mọi tài liệu khác):", *specs]
        lines = [line for line in lines if line.strip() not in specs]
    text = "\n".join(head)
    if lines:
        text += "\nMô tả:"
        for line in lines:
            if len(text) + len(line) + 1 > PRODUCT_LIMIT:
                break
            text += "\n" + line
    return {"name": f"website: {product.get('name') or ''}", "text": text}


def selected_products(be, article: dict) -> list[dict]:
    """Products for this article's Hupuna facts; none in research mode or when the catalog cannot be read."""
    if article.get("research_mode"):
        return []
    try:
        products = be.products()
    except BeError:
        return []
    return select_products(products, [article["focus_keyword"], *article["secondary"]], article.get("product_ids"))
