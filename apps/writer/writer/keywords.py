"""Bộ từ khóa của bài (đặc tả §6.2): long-tail lọc bằng code, LSI và ngữ nghĩa lấy từ nghiên cứu đối thủ."""

import re
import unicodedata

LONG_TAIL_LIMIT = 15
LSI_LIMIT = 20
SEMANTIC_LIMIT = 18
# Từ chỉ ý định, không phải tên sản phẩm. Giống luật KW-07 của nghiên cứu từ khóa.
INTENT_WORDS = set("gia mua ban si le re loai noi o dau cach nao tot nhat bao nhieu la gi cua cho".split())

# Câu hỏi cụ thể: bắt đầu bằng một trong các cụm này hoặc kết thúc bằng dấu hỏi.
QUESTION_STARTS = (
    "gia", "bao nhieu", "tai sao", "vi sao", "the nao", "nhu the nao", "lam sao", "lam the nao",
    "sao", "co nen", "nen", "o dau", "dau", "khi nao", "bao lau", "la gi", "nhung gi", "gi", "nao",
)


def deaccent(text: str) -> str:
    """Chữ thường bỏ dấu tiếng Việt, để so khớp và bỏ trùng."""
    text = text.replace("đ", "d").replace("Đ", "D").casefold()
    return "".join(ch for ch in unicodedata.normalize("NFD", text) if not unicodedata.combining(ch))


def _key(text: str) -> str:
    """Khóa bỏ trùng: bỏ dấu, bỏ dấu câu."""
    return " ".join(re.sub(r"[^a-z0-9]+", " ", deaccent(text)).split())


def _is_question(phrase: str) -> bool:
    flat = deaccent(phrase)
    return phrase.endswith("?") or any(flat == start or flat.startswith(start + " ") for start in QUESTION_STARTS)


def _is_long_tail(phrase: str) -> bool:
    return len(phrase.split()) >= 4 or _is_question(phrase)


# Heading của trang đối thủ hay lọt vào làm "từ khóa": không phải thứ người ta gõ.
HEADING_STARTS = ("cau hoi thuong gap", "tong quan", "gioi thieu", "tim hieu", "nhung dieu can biet", "tat tan tat", "faq")
MAX_WORDS = 14


def _is_junk(phrase: str, competitors: list[str]) -> bool:
    """Heading, câu dài lê thê hoặc có tên đối thủ."""
    key = _key(phrase)
    if len(phrase.split()) > MAX_WORDS or any(key == h or key.startswith(h + " ") for h in HEADING_STARTS):
        return True
    padded = f" {key} "
    return any(c_key and f" {c_key} " in padded for c_key in (_key(c) for c in competitors))


def _product_words(focus: str) -> set[str]:
    """Các từ sản phẩm của từ khóa chính ("giá màng PE" → mang, pe)."""
    words = set(_key(focus).split())
    return words - INTENT_WORDS or words


# Cách hỏi đứng trước tên sản phẩm ("cách chọn băng dính vải" → "băng dính vải").
_LEADS = ("huong dan", "kinh nghiem", "phan biet", "so sanh", "cach", "chon", "lua chon", "su dung", "do", "tinh", "kich thuoc")


def product_name(focus: str) -> str:
    """Tên sản phẩm còn lại khi bỏ cách hỏi ở đầu từ khóa; bỏ hết thì giữ nguyên từ khóa."""
    words = focus.split()
    while len(words) > 2:
        lead = next((n for lead in _LEADS if _key(" ".join(words[:(n := len(lead.split()))])) == lead), 0)
        if not lead or len(words) - lead < 2:
            break
        words = words[lead:]
    return " ".join(words)


def _on_topic(phrase: str, product_words: set[str]) -> bool:
    return product_words <= set(_key(phrase).split())


def _pack_items(pack: dict | None, kind: str, limit: int) -> list[dict]:
    """Chỉ lấy mục đang được tick (`selected`) theo kind; writer không tự đếm LSI."""
    items = pack.get("items", []) if pack else []
    picked = [
        {"keyword": item["term"], "source": "competitor", "volume": None}
        for item in items
        if item.get("kind") == kind and item.get("selected")
    ]
    return picked[:limit]


def build_keyword_set(
    article: dict, report: dict | None, suggestions: list[str], pack: dict | None, competitors: list[str] | tuple = ()
) -> dict:
    """Dựng bộ từ khóa: long-tail từ PAA, gợi ý tìm kiếm và từ khóa đối thủ; LSI và ngữ nghĩa từ pack đã tick."""
    focus = _product_words(product_name(article["focus_keyword"]))
    candidates: list[tuple[str, str, int | None]] = [
        *((question, "paa", None) for question in article.get("questions", [])),
        *((s, "suggest", None) for s in suggestions or []),
        *((d["keyword"], "competitor", d.get("searchVolume")) for d in (report or {}).get("domainKeywords", [])),
    ]
    merged: dict[str, dict] = {}
    for keyword, source, volume in candidates:
        text = " ".join(keyword.split())
        if not text or not _is_long_tail(text) or not _on_topic(text, focus) or _is_junk(text, list(competitors)):
            continue
        entry = merged.setdefault(_key(text), {"keyword": text, "volume": volume, "origins": []})
        if source not in entry["origins"]:
            entry["origins"].append(source)
        if volume is not None and entry["volume"] is None:
            entry["volume"] = volume
    for entry in merged.values():
        # Nhãn nguồn: đối thủ (có số liệu thật) trên paa trên suggest.
        entry["source"] = next(s for s in ("competitor", "paa", "suggest") if s in entry["origins"])
    # Xếp theo lượt tìm rồi theo số nguồn; thứ tự vào giữ nguyên cho các cụm bằng điểm.
    long_tail = sorted(merged.values(), key=lambda e: (-(e["volume"] or 0), -len(e["origins"])))[:LONG_TAIL_LIMIT]
    return {
        "longTail": [{key: entry[key] for key in ("keyword", "source", "volume")} for entry in long_tail],
        "lsi": _pack_items(pack, "lsi", LSI_LIMIT),
        "semantic": _pack_items(pack, "semantic", SEMANTIC_LIMIT),
    }
