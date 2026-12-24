"""Hồ sơ sản phẩm của một từ khóa: Hupuna có bán vật này không, có những loại nào, thông số và giá thật."""

from writer.be_client import BeError
from writer.keywords import product_name
from writer.knowledge import fold
from writer.product_notes import confirmed_sells, notes_for, notes_text
from writer.site_products import (
    attribute_text, bare_name, is_named_by, price_text, render_product_doc, render_products_section, select_products)

MAIN_PRODUCTS = 3
DETAILED = 5
PRICE_TABLES = 12
FAMILY_ROWS = 40
NEAR_NAMES = 8
STATUS_NAME = "Hupuna có bán vật này không"


def _row(product: dict, with_price: bool) -> str:
    parts = [str(product.get("name") or ""), attribute_text(product.get("attributes"))[:400]]
    if with_price and (price := price_text(product.get("price"))):
        parts.append(f"giá từ {price}")
    return "- " + " | ".join(part for part in parts if part)


def _near(products: list[dict], keyword: str) -> list[str]:
    """Hàng cùng họ nhưng khác vật: "băng dính vải" → "Băng dính hàng dễ vỡ"."""
    head = fold(bare_name(product_name(keyword))).split()[:2]
    if len(head) < 2:
        return []
    names = [str(p.get("name") or "") for p in products if set(head) <= set(fold(str(p.get("name") or "")).split())]
    return sorted(dict.fromkeys(names), key=len)[:NEAR_NAMES]


def family_doc(products: list[dict], keyword: str, with_price: bool = False) -> dict | None:
    """Mọi loại Hupuna có của đúng vật đó, mỗi loại một dòng, để bài không bỏ sót cỡ hay khổ."""
    named = [p for p in products if is_named_by(p, [keyword])]
    if not named:
        return None
    return {"name": f"Các loại {bare_name(product_name(keyword))} Hupuna đang có ({len(named)} sản phẩm)",
            "text": "\n".join(_row(p, with_price) for p in named[:FAMILY_ROWS])}


def status_text(products: list[dict], keyword: str, sells: str | None = None) -> str:
    """Câu trả lời thẳng cho AI, để nó không tự đoán từ các sản phẩm tên gần giống; trống khi chưa có danh mục."""
    thing = bare_name(product_name(keyword))
    if sells == "yes":
        return f'CÓ. Người dùng đã xác nhận Hupuna có bán hoặc nhận làm "{thing}". Chỉ nêu thông số và giá có trong dữ liệu.'
    if sells == "no":
        return f'KHÔNG. Người dùng đã xác nhận Hupuna không bán "{thing}": viết như bài kiến thức, không mời đặt mua món này.'
    if not products:
        return ""
    if any(is_named_by(p, [keyword]) for p in products):
        return f'CÓ. Hupuna có bán "{thing}". Dùng đúng thông số, cỡ và giá ghi trong dữ liệu sản phẩm.'
    lines = [
        f'KHÔNG THẤY sản phẩm nào tên "{thing}" trong danh mục của Hupuna.',
        "Nếu đây là một món hàng: viết như bài kiến thức, không viết hay gợi ý rằng Hupuna bán, sản xuất, có sẵn hoặc báo giá món này,"
        " không mời đặt mua món này, không gán thông số hay giá của sản phẩm khác cho nó.",
        "Nếu đây là một việc làm hoặc dịch vụ: không kết luận Hupuna có làm hay không, chỉ hướng dẫn cách làm.",
    ]
    if near := _near(products, keyword):
        lines.append("Hàng cùng họ Hupuna có, là vật khác: " + "; ".join(near)
                     + ". Chỉ nhắc khi nó thật sự hợp với việc của người đọc, và gọi đúng tên.")
    return "\n".join(lines)


def shown_products(products: list[dict], article: dict) -> list[dict]:
    """Sản phẩm được chọn, rồi các loại khác của đúng vật đó: tên gần nhau thì điểm chọn như nhau,
    nên phải lấy thêm cho đủ dải cỡ và bảng giá."""
    keyword = article["focus_keyword"]
    chosen = select_products(products, [keyword, *article["secondary"]], article.get("product_ids"), MAIN_PRODUCTS)
    if article.get("product_ids") is not None:
        return chosen
    return [*chosen, *(p for p in products if is_named_by(p, [keyword]) and not any(p is c for c in chosen))]


def priced_products(be, article: dict) -> list[dict]:
    """Sản phẩm mà bài được nêu giá."""
    if article.get("research_mode"):
        return []
    try:
        return shown_products(be.products(), article)[:PRICE_TABLES]
    except BeError:
        return []


def product_profile(be, article: dict, store=None) -> dict:
    """{listed, text, prices, confirmed}; listed là None khi không đọc được danh mục, để không ai kết luận là Hupuna không bán."""
    try:
        products = be.products()
    except BeError:
        products = []
    keyword = article["focus_keyword"]
    notes = notes_for(store, keyword)
    confirmed, sells = notes_text(notes), confirmed_sells(notes, keyword)
    if not products:
        return {"listed": None, "text": status_text([], keyword, sells), "prices": "", "confirmed": confirmed}
    blocks = [f"{STATUS_NAME}? {status_text(products, keyword, sells)}"]
    if family := family_doc(products, keyword, with_price=True):
        blocks.append(f"{family['name']}:\n{family['text']}")
    shown = shown_products(products, article)
    prices = render_products_section(shown[:PRICE_TABLES])
    if shown:
        blocks.append(prices)
        blocks += [render_product_doc(p)["text"] for p in shown[:DETAILED]]
    return {"listed": any(is_named_by(p, [keyword]) for p in products), "text": "\n\n".join(blocks), "prices": prices, "confirmed": confirmed}
