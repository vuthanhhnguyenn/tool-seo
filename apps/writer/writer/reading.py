"""Kết quả đọc toàn bộ bài top và nguồn nước ngoài (API: competitors/runs/:id/reading), và phần cuối bài lấy từ đó."""

import re
from html import escape
from urllib.parse import urlsplit

from writer.context import tagged
from writer.encyclopedia import is_encyclopedia
from writer.keywords import deaccent
from writer.knowledge import fold
from writer.models import Outline, OutlineSection
from writer.style import CUT_OFF

TAG = "bai_top_da_doc"
MAX_FACTS = 40
MAX_SOURCES = 6
CONCLUSION_WORDS = 110
FAQ_LEAST, FAQ_ENOUGH = 3, 5
MARKET = re.compile(r"cagr|thị trường toàn cầu|quy mô thị trường|tỷ usd|triệu usd|tăng trưởng thị trường")
HOW_TO = re.compile(r"\bcách\b|hướng dẫn|quy trình|\bbước\b|làm sao|làm thế nào|thao tác|trình tự")
SELLER_QUESTION = re.compile(r"ở đâu|tối thiểu|bao nhiêu tiền|giá|chi phí")
CITABLE = ("guide", "standard", "news")
CONCLUSION_HEADINGS = ("ket luan", "loi ket", "tong ket", "tom lai")


def reading_of(be, article: dict) -> dict | None:
    """Bài không có lượt đối thủ, lượt cũ chưa đọc hoặc đọc lỗi thì None: bài vẫn viết như trước."""
    run_id = article.get("competitor_run_id")
    reading = be.competitor_reading(run_id) if run_id else None
    return reading if reading and reading.get("synthesis") else None


def reading_packet(reading: dict | None) -> list[str]:
    """Một khối để tham khảo. Số liệu trong đó không vào văn bản của bộ rule, nên người duyệt vẫn thấy chúng được đánh dấu."""
    if not reading:
        return []
    found = reading["synthesis"]
    lines = [f"Người tìm từ khóa này cần: {found['searchNeed']}"]
    if reading.get("thinVietnamese"):
        lines.append("Bài tiếng Việt về từ khóa này còn ít: khai thác kỹ phần từ nguồn nước ngoài.")
    for label, rows in (("Ý phải có", found["mustHave"]), ("Ý giúp bài hơn các bài đang đứng top", found["opportunities"]),
                        ("Điểm mới các bài tiếng Việt chưa nói", found.get("updates") or [])):
        if rows:
            lines += [f"{label}:", *[f"- {row['topic']}: {row['detail']}" for row in rows]]
    # Nguồn chuẩn và nguồn nước ngoài trước: đó là phần bài tiếng Việt thường thiếu.
    sources = sorted(reading["sources"], key=lambda s: (not s["authoritative"], s["origin"] != "foreign"))
    facts = [f"- {fact['text']} ({'nguồn nước ngoài' if source['origin'] == 'foreign' else 'bài tiếng Việt'})"
             for source in sources for fact in source["facts"]]
    if facts:
        lines += ["Thông số và định nghĩa đọc được:", *facts[:MAX_FACTS]]
    for label, rows in (("Câu người đọc hay hỏi", found["questions"]), ("Thuật ngữ nên dùng", found["terms"]),
                        ("Điều cần chốt ở kết luận", found["conclusion"])):
        if rows:
            lines += [f"{label}:", *[f"- {row}" for row in rows]]
    return [tagged(TAG, "\n".join(lines))]


def reading_facts(reading: dict | None) -> str:
    """Các thông số đọc được, để lượt đối chiếu biết số nào trong bài có nguồn."""
    updates = ((reading or {}).get("synthesis") or {}).get("updates") or []
    return "\n".join([*(fact["text"] for source in (reading or {}).get("sources", []) for fact in source["facts"]),
                      *(t["detail"] for t in updates)])


def reading_text(reading: dict | None) -> str:
    """Mọi điều ghi lại từ các trang, kể cả câu nguyên văn: để biết một số hay một mã có xuất hiện ở nguồn nào không."""
    rows = [reading_facts(reading)]
    for source in (reading or {}).get("sources", []):
        rows += [*(source.get("points") or []), *(fact.get("quote") or "" for fact in source["facts"])]
    return "\n".join(row for row in rows if row)


def is_conclusion(heading: str) -> bool:
    return " ".join(deaccent(heading).split()).startswith(CONCLUSION_HEADINGS)


def ensure_conclusion(outline: Outline, article: dict, reading: dict | None = None) -> None:
    """Bài viết nào cũng khép lại bằng một mục kết luận; người duyệt vẫn sửa hoặc xóa được mục này."""
    if (article.get("page_type") or "blog") == "product" or not outline.sections:
        return
    endings = [s for s in outline.sections if s.level == 2 and is_conclusion(s.heading)]
    if endings:
        last = endings[-1]
        outline.sections = [*[s for s in outline.sections if s is not last], last]
        return
    wanted = (article.get("style") or {}).get("h2Count")
    if wanted and sum(s.level == 2 for s in outline.sections) >= wanted:
        return
    focus = article["focus_keyword"]
    points = (reading or {}).get("synthesis", {}).get("conclusion") or [
        f"Chốt lại lựa chọn hoặc cách làm phù hợp nhất về {focus} cho từng trường hợp đã nói trong bài",
        "Việc người đọc nên làm tiếp theo và thông tin cần chuẩn bị sẵn",
    ]
    extra = {"intent": outline.sections[-1].intent} if outline.sections[-1].intent else {}
    outline.sections.append(OutlineSection.model_validate({
        "heading": f"Kết luận: điều cần nhớ về {focus}", "level": 2, "format": "doan",
        "angle": f"Đọc xong thì nên quyết định và làm gì với {focus}?",
        "mustCover": points[:4], "secondary": [], "targetWords": CONCLUSION_WORDS, **extra,
    }))


def fill_faq(outline: Outline, article: dict, reading: dict | None = None) -> None:
    """AI bỏ trống hoặc đưa quá ít câu hỏi: lấy thêm câu người đọc hay hỏi ở các bài top."""
    if (article.get("page_type") or "blog") == "product" or len(outline.faq) >= FAQ_LEAST:
        return
    taken = {fold(text) for text in [*outline.faq, *(s.heading for s in outline.sections)]}
    for question in (reading or {}).get("synthesis", {}).get("questions") or []:
        # Giá, nơi mua và số lượng tối thiểu là chuyện riêng của Hupuna, nguồn đã đọc không trả lời được.
        if fold(question) in taken or SELLER_QUESTION.search(question.lower()):
            continue
        taken.add(fold(question))
        outline.faq.append(question)
        if len(outline.faq) == FAQ_ENOUGH:
            return


def _useful_updates(reading: dict | None) -> list[str]:
    """Điểm mới người đọc dùng được; quy mô thị trường là chuyện của nhà đầu tư."""
    rows = ((reading or {}).get("synthesis") or {}).get("updates") or []
    return [f"{t['topic']}: {t['detail']}" for t in rows if not MARKET.search(f"{t['topic']} {t['detail']}".lower())]


def fill_ideas(outline: Outline, reading: dict | None = None) -> None:
    """Mục AI để trống "ý phải nói" lấy ý từ các bài đã đọc; điểm mới chưa có mục nào nhắc thì giao cho mục gần nhất."""
    if not reading:
        return
    found = reading["synthesis"]
    body = [s for s in outline.sections if not is_conclusion(s.heading)]
    empty = [s for s in body if not s.must_cover]

    def words(text: str) -> set[str]:
        return {w for w in re.findall(r"\w+", text.lower()) if len(w) >= 2}

    def give(idea: str, sections: list[OutlineSection]) -> None:
        ranked = [(len(words(idea.split(":")[0]) & words(" ".join([s.heading, s.angle, *s.terms]))), s) for s in sections if len(s.must_cover) < 5]
        best = max(ranked, key=lambda pair: pair[0], default=(0, None))
        if best[0] >= 2:
            best[1].must_cover = [*best[1].must_cover, idea]

    for row in [*found["mustHave"], *found["opportunities"]] if empty else []:
        give(f"{row['topic']}: {row['detail']}", empty)
    planned = words(" ".join(idea for s in outline.sections for idea in s.must_cover))
    for idea in _useful_updates(reading)[:3]:
        own = words(idea)
        if len(own & planned) < len(own) * 0.8:
            give(idea, body)


def fix_formats(outline: Outline) -> None:
    """Chỉ việc làm theo thứ tự mới đánh số bước; phân loại hay thông số thì viết đoạn văn."""
    for s in outline.sections:
        if s.format == "cac_buoc" and not HOW_TO.search(f"{s.heading} {s.angle}".lower()):
            s.format = "doan"


def fit_lengths(outline: Outline, wanted: int) -> None:
    """AI hay chia tổng số từ lệch với độ dài đã chọn: kéo các mục chính về đúng tổng, giữ tỷ lệ giữa chúng.
    Dàn ý dừng giữa chừng thì để nguyên, vì chỗ thiếu là mục chứ không phải số từ."""
    sections = outline.sections
    total = sum(s.target_words for s in sections)
    if total < wanted * CUT_OFF or abs(total - wanted) <= wanted * 0.05:
        return
    # Đoạn dẫn của H2 có H3 và mục kết luận vốn ngắn, không kéo dài ra.
    flexible = [s for i, s in enumerate(sections) if not is_conclusion(s.heading)
                and not (s.level == 2 and i + 1 < len(sections) and sections[i + 1].level == 3)]
    current = sum(s.target_words for s in flexible)
    room = wanted - (total - current)
    if not current or room <= 0:
        return
    for s in flexible:
        s.target_words = max(60, round(s.target_words * room / current / 10) * 10)


def cited_sources(reading: dict | None) -> list[dict]:
    """Nguồn được nêu dưới bài: tổ chức tiêu chuẩn, tài liệu và báo nước ngoài đã đọc; không nêu trang bán hàng.
    Nguồn chuẩn đứng đầu, rồi tới nguồn của các điểm mới."""
    if not reading:
        return []
    good = [s for s in reading["sources"] if not is_encyclopedia(s["url"]) and s["points"] and s["kind"] != "shop"
            and (s["authoritative"] or (s["origin"] == "foreign" and s["kind"] in CITABLE))]
    behind_news = {url for t in (reading.get("synthesis") or {}).get("updates") or [] for url in t["sourceUrls"]}
    good.sort(key=lambda s: (not s["authoritative"], s["url"] not in behind_news))
    return [{"title": (s["title"] or s["domain"]).strip(), "url": s["url"], "official": bool(s["authoritative"])} for s in good[:MAX_SOURCES]
            if urlsplit(s["url"]).scheme in ("http", "https")]


def list_html(heading: str, rows: list[dict], outside: bool = False) -> str:
    """Một mục cuối bài: tiêu đề và danh sách link."""
    if not rows:
        return ""
    def more(row: dict) -> str:
        if not outside:
            return ""
        return f' target="_blank" rel="{"noopener" if row.get("official") else "nofollow noopener"}"'

    items = "\n".join(f'<li><a href="{escape(r["url"], quote=True)}"{more(r)}>{escape(r["title"])}</a></li>' for r in rows)
    return f"<h2>{heading}</h2>\n<ul>\n{items}\n</ul>"
