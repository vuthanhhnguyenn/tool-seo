"""Match and render real products from Hupuna's catalog."""

import re
from decimal import Decimal, InvalidOperation

from writer.be_client import BeError
from writer.keywords import product_name
from writer.knowledge import fold
from writer.links import words_as_typed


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


# Sau các chữ này là việc sử dụng, nơi bán hoặc câu hỏi, không còn là tên sản phẩm.
_USE = re.compile(r"\s+(?:đựng|cho|để|dùng|bọc|đóng|quấn|dán|gửi|chuyển|tại|ở|là|loại|giá|mua|bán|size|theo|khi|có)(?!\w).*", re.IGNORECASE)
_ASK = re.compile(r"^(?:giá|mua|bán|đặt|báo giá|kích thước|độ dày|các loại)\s+", re.IGNORECASE)
_PLACES = re.compile(
    r"\s+(?:hà nội|bình dương|đà nẵng|thủ đức|nha trang|sài gòn|đồng nai|hải phòng|cần thơ|long an|bắc ninh|tp\.?\s*hcm|hồ chí minh|hcm|"
    r"cầu giấy|đống đa|hoàng mai|thanh xuân|long biên|hà đông|hai bà trưng|ba đình|nam từ liêm|bắc từ liêm|gia lâm|đông anh|thanh trì|"
    r"nhà bè|bình chánh|củ chi|hóc môn|gò vấp|tân bình|bình thạnh|bình tân|tân phú|phú nhuận|"
    r"sơn la|hòa bình|thái nguyên|bắc giang|hưng yên|hải dương|hà nam|nam định|thái bình|ninh bình|thanh hóa|nghệ an|vinh|"
    r"quảng ninh|phú thọ|vĩnh phúc|lào cai|yên bái|lạng sơn|hà tĩnh|quảng nam|huế|vũng tàu|tây ninh|bình phước|tiền giang|đắk lắk|gia lai|lâm đồng)(?!\w)",
    re.IGNORECASE)


_LAYERS = re.compile(r"\s*\d+\s*lớp(?!\w)", re.IGNORECASE)  # An option of a product, listed in its attributes.
# Một vật, nhiều tên bán.
_SAME_NAME = (("bang keo", "bang dinh"), ("mang xop hoi", "bong khi"), ("xop hoi", "bong khi"), ("xop no", "bong khi"))


def _plain_name(text: str) -> set[str]:
    plain = " ".join(re.findall(r"\w+", fold(text)))
    for other, name in _SAME_NAME:
        plain = re.sub(rf"\b{other}\b", name, plain)
    return set(plain.split())


def bare_name(name: str) -> str:
    """The thing itself: "giá thùng carton 5 lớp đóng hàng Bình Dương" → "thùng carton"."""
    name = _LAYERS.sub("", _PLACES.sub("", _ASK.sub("", name)))
    head = _USE.sub("", name)
    return head if len(head.split()) >= 2 else name


_THING = re.compile(r"(?<!\w)(?:hộp|thùng|túi|khay|cuộn|băng|màng|xốp|giấy|tem|decal)(?:\s+[^\W\d_]+){1,2}", re.IGNORECASE)
_THING_ENDS = {"và", "hay", "hoặc", "với", "theo", "gửi", "kèm", "khác", "nhóm", "là", "có", "cho", "để", "khi", "từ", "ở", "của", "gặp",
               "đúng", "nào", "gì", "loại", "mã", "đựng", "dùng", "tại", "trong", "sẵn", "này", "được", "không", "cần", "nên"}


def things_named(texts: list[str]) -> list[str]:
    """Các món được gọi tên trong heading: "Hộp nắp gài 0427 và hộp âm dương nhóm 03" → hộp nắp gài, hộp âm dương."""
    found = []
    for text in texts:
        for match in _THING.finditer(text):
            words = match.group().lower().split()
            end = next((i for i, word in enumerate(words) if word in _THING_ENDS), len(words))
            if end >= 2:
                found.append(" ".join(words[:end]))
    return list(dict.fromkeys(found))


def names_place(text: str) -> bool:
    return bool(_PLACES.search(f" {text}"))


def _use_words(text: str) -> set[str]:
    """Phần nói dùng vào việc gì: "hộp carton đựng giày" → {"giày"}, "thùng carton" → rỗng."""
    use = _PLACES.sub("", text)[len(bare_name(text)):]
    return words_as_typed(use, text) - {"đựng", "dùng", "cho", "để"}


def names_same_use(title: str, focus: str) -> bool:
    """Trang nói đúng công dụng của từ khóa: "mua hộp carton đựng giày Hà Nội" với "hộp carton đựng giày"."""
    use = _use_words(focus)
    return bool(use) and len(use & words_as_typed(title, focus)) >= min(2, len(use))


def names_other_use(title: str, focus: str) -> bool:
    """Trang về món đựng thứ khác: bài "hộp carton đựng giày" không dẫn sang "hộp carton đựng nồi cơm điện"."""
    if re.search(r"(?<!\w)đựng\s", title, re.IGNORECASE) is None or names_same_use(title, focus):
        return False
    # Từ khóa không nói đựng gì thì trang phải nói đúng món đó: "túi khí" không dẫn sang "túi giấy đựng giày".
    return bool(_use_words(focus)) or not words_as_typed(bare_name(product_name(focus)), focus) <= words_as_typed(title, focus)


_SEASONS = ("trung thu", " tet", "noel", "giang sinh")  # Hàng theo mùa chỉ hợp với bài về đúng mùa đó.


def names_other_season(title: str, focus: str) -> bool:
    return any(season in f" {fold(title)}" and season not in f" {fold(focus)}" for season in _SEASONS)


def names_size(title: str) -> bool:
    """Trang của đúng một cỡ, như "Hộp carton 20x15x10cm"."""
    return re.search(r"\d\s*[x×]\s*\d", title, re.IGNORECASE) is not None


def is_near_product(title: str, focus: str) -> bool:
    """Món gần với từ khóa để người đọc xem tiếp: cùng loại vật và chung thêm một chữ của tên món, không phải món đựng
    thứ khác hay một cỡ lẻ. "Túi khí chèn hàng" dẫn được sang "túi bóng khí", không sang "túi giấy đựng trà"."""
    own = re.findall(r"\w+", product_name(focus).lower())
    if len(own) < 2 or names_size(title) or (re.search(r"(?<!\w)đựng\s", title, re.IGNORECASE) and not names_same_use(title, focus)):
        return False
    words = words_as_typed(title, focus)
    head = words_as_typed(own[0], focus)
    return head <= words and len(words_as_typed(" ".join(own), focus) & words) >= 2


def _named_products(keyword: str) -> list[set[str]]:
    """The product or products a keyword names, as the words a product name must all carry:
    "khay carton lạnh" is not any "khay carton", "thùng carton đóng hàng" is any "thùng carton"."""
    named = []
    for side in re.split(r"\s+(?:và|hay|với|hoặc)\s+|,", keyword):
        words = _plain_name(bare_name(product_name(" ".join(side.split()))))
        if words:
            named.append(words)
    return named


def is_named_by(product: dict, keywords: list[str]) -> bool:
    own = _plain_name(f"{product.get('name') or ''} {product.get('focusKeyword') or ''}")
    return any(words <= own for keyword in keywords for words in _named_products(keyword))


def select_products(products: list[dict], keywords: list[str], product_ids: list[int] | None, limit: int = 3) -> list[dict]:
    """The products an article may use: the user's own list, else the products its keywords really name.

    A near namesake is left out: its specs would pull the article towards another product."""
    if product_ids is not None:
        by_id = {p.get("id"): p for p in products}
        return [by_id[i] for i in product_ids if i in by_id]
    main = keywords[0] if keywords else ""
    by_focus = sorted(
        (p for p in products if p.get("focusKeyword") and _same_topic(main, str(p["focusKeyword"])) and is_named_by(p, keywords)),
        key=lambda p: p.get("id") or 0,
    )
    chosen: list[dict] = []
    named = [p for p in products if is_named_by(p, keywords)]
    # Same thing sold under another name shares no word with the keyword.
    for product in [*by_focus, *(match_products(named, keywords, limit) or named)]:
        if not any(product is other for other in chosen):
            chosen.append(product)
    return chosen[:limit]


PRODUCT_LIMIT = 4000
SPEC_LIMIT = 1200
_SPEC_ROW = re.compile(r"^\s*[^|\[]{2,40}\s\|\s*\S")
_PRICE_ROW = re.compile(r"^\s*(?:đơn\s+)?giá\b|\d\s*(?:đ|vnđ|₫)(?!\w)|\|\s*giá\b", re.IGNORECASE)
_AMOUNT = re.compile(r"\d{1,3}(?:[.,]\d{3})+\s*(?:đ|vnđ|₫)(?!\w)", re.IGNORECASE)
PRICE_ROWS = 24
_MEASURE = re.compile(r"\d\s*(?:kg|gsm|mic|micron|µm|mm|cm|%|lớp)(?!\w)", re.IGNORECASE)


def attribute_text(attrs) -> str:
    """"Khổ: 40x30; Lớp: 3, 5" from the dict or list shape a product may carry."""
    pairs = attrs.items() if isinstance(attrs, dict) else (
        (a.get("name", ""), a.get("values", [])) for a in attrs or [] if isinstance(a, dict))
    rendered = []
    for key, value in pairs:
        values = value if isinstance(value, list) else [value]
        rendered.append(f"{key}: {', '.join(str(v) for v in values)}")
    return "; ".join(rendered)


def price_text(price) -> str:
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
        if price := price_text(product.get("price")):
            lines.append(f"  Giá: {price}")
        if table := _price_table(product.get("description")):
            lines += ["  Bảng giá tham khảo theo quy cách (giá chỉ đúng cho dòng của nó):", *(f"  {row}" for row in table)]
    return "\n".join(lines)


def render_product_doc(product: dict) -> dict:
    """A product as a reference document (level 2): specs and description, never the price.

    Only the description is cut, at a line, so a table row is never split."""
    head = [f"Tên: {product.get('name') or ''}", f"URL: {product.get('url') or ''}"]
    if attributes := attribute_text(product.get("attributes")):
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
        # Dòng có số đo (chịu tải, độ dày, cách chọn) hay nằm cuối trang, nên giữ chỗ cho chúng trước.
        room, kept = PRODUCT_LIMIT - len(text), set()
        for index in sorted(range(len(lines)), key=lambda i: (not _MEASURE.search(lines[i]) or bool(_PRICE_ROW.search(lines[i])), i)):
            if len(lines[index]) + 1 <= room:
                kept.add(index)
                room -= len(lines[index]) + 1
        text += "".join("\n" + line for index, line in enumerate(lines) if index in kept)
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
