"""Một phần của bài (mở bài hoặc một mục) và cách ghép các phần thành bài."""

import re
from collections.abc import Sequence
from dataclasses import dataclass

from writer.line_breaks import real_breaks

INTRO = -1
# Model không còn được yêu cầu dẫn nguồn; dấu ⟦...⟧ nếu lỡ viết thì bỏ.
_MARKER = re.compile(r"[ \t]*⟦[^⟦⟧]*⟧")
# Nhãn của phiếu giao việc mà model đôi khi chép vào đầu đoạn; bài đăng không bao giờ cần chúng.
_PACKET_LABEL = re.compile(
    r"^([ \t]*(?:[-*][ \t]+)?)\**(?:Mục cha|Mục con|Mục này trả lời|Vị trí trong bài|Dạng trình bày|Ý định của mục này"
    r"|Mục khác biệt|Phải nói|Viết mục)\**[ \t]*:\**[ \t]*(\w?)",
    re.MULTILINE | re.IGNORECASE,
)
# Ngày đồng bộ là chuyện của tool; giá vẫn được ghi là giá tham khảo.
_SYNC_DATE = re.compile(
    r",?[ \t]*(?:tại|vào|theo|tính đến)?[ \t]*(?:dữ liệu[ \t]+)?(?:ngày[ \t]+)?đồng bộ(?:[ \t]+ngày)?[ \t]*"
    r"\**\d{1,2}/\d{1,2}/\d{4}\**",
    re.IGNORECASE,
)
_HEADING = re.compile(r"^[ \t]*#{1,6}[ \t]+([^\n]*)(?:\n+|\Z)", re.MULTILINE)


@dataclass
class Part:
    index: int
    text: str
    complete: bool = True


def _without_headings(raw: str, others: set[str]) -> str:
    """Headings come from the outline, so none written by the model stays.

    Text under another section's heading belongs to that section and is cut.
    """
    raw = re.sub(r"\A\s*#{1,6}[^\n]*(\n+|\Z)", "", raw)
    for found in _HEADING.finditer(raw):
        if found.group(1).strip().casefold() in others:
            raw = raw[: found.start()]
            break
    return _HEADING.sub("", raw)


def clean_text(raw: str) -> str:
    text = _MARKER.sub("", real_breaks(raw)).replace("⟦", "").replace("⟧", "")
    text = _PACKET_LABEL.sub(lambda m: m.group(1) + m.group(2).upper(), text)
    return _SYNC_DATE.sub("", text).strip()


def ends_midway(text: str) -> bool:
    """A long last paragraph without an ending mark: some models say they finished when they did not."""
    last = text.strip().rsplit("\n", 1)[-1].strip()
    if re.match(r"[|#>*-]|\d+[.)]\s", last) or len(last.split()) < 12:
        return False
    return last[-1].isalnum() or last[-1] in ",;"


_DIGIT = r"(?:không|một|mốt|hai|ba|bốn|tư|năm|lăm|sáu|bảy|tám|chín|mười|mươi|trăm|nghìn|ngàn|linh|lẻ)"
_SPELLED = re.compile(
    rf"\b{_DIGIT}(?: {_DIGIT})* phần trăm\b"
    rf"|\bngày (?:mùng )?{_DIGIT}(?: {_DIGIT})* tháng {_DIGIT}\b"
    rf"|\bnăm hai(?: {_DIGIT}){{2,}}",
    re.IGNORECASE,
)


def spelled_figures(text: str) -> str:
    """The first percentage, date or year written out in words, or nothing. Gemini does it now and then,
    and gets the figure wrong on the way ("hai nghìn không mươi" for 2030)."""
    found = _SPELLED.search(text)
    return found.group(0) if found else ""


_NAMED_GAP = re.compile(r"\[CẦN BỔ SUNG:\s*([^\]]+?)\s*\]")


def unwrap_page_names(text: str, titles: Sequence[str]) -> str:
    """AI đôi khi đặt tên trang cần nhắc vào ngoặc [CẦN BỔ SUNG]: đó không phải chỗ thiếu, nên giữ lại chữ, bỏ ngoặc."""
    known = [" ".join(title.casefold().split()) for title in titles]

    def plain(match: re.Match) -> str:
        name = " ".join(match.group(1).casefold().split())
        if len(name.split()) < 3 or not any(name in title for title in known):
            return match.group(0)
        return match.group(1)[0].lower() + match.group(1)[1:]

    return _NAMED_GAP.sub(plain, text)


def page_titles(doc: dict, index: int) -> list[str]:
    if index == INTRO:
        return []
    return [t["title"] for t in doc["outline"]["sections"][index].get("linkTargets") or [] if t.get("kind") != "external"]


_SENTENCE = re.compile(r"(?<=[.!?])\s+(?=\S)")


def drop_said_twice(text: str) -> str:
    """Hai câu trong một đoạn nói y một ý, câu sau chỉ dài hơn hoặc ngắn hơn: giữ câu đủ ý hơn."""
    def words(sentence: str) -> set[str]:
        return set(re.findall(r"\w+", sentence.lower()))

    paragraphs = text.split("\n")
    for at, paragraph in enumerate(paragraphs):
        if re.match(r"\s*(?:\||[-*+]\s|\d+[.)]\s)", paragraph):
            continue
        kept: list[str] = []
        for sentence in _SENTENCE.split(paragraph):
            own = words(sentence)
            # Phải chứa trọn nhau: khác một chữ ("cánh trong", "cánh ngoài", "0201", "không") là đã khác ý.
            twin = next((i for i, other in enumerate(kept) if min(len(own), len(words(other))) >= 8
                         and (own <= words(other) or words(other) <= own)), None)
            if twin is None:
                kept.append(sentence)
            elif len(own) > len(words(kept[twin])):
                kept[twin] = sentence
        if len(kept) < len(_SENTENCE.split(paragraph)):
            paragraphs[at] = " ".join(kept)
    return "\n".join(paragraphs)


def make_part(index: int, raw: str, complete: bool, others: set[str] = frozenset(), pages: Sequence[str] = ()) -> Part:
    text = drop_said_twice(unwrap_page_names(clean_text(_without_headings(raw, others)), pages))
    return Part(index, text, complete and bool(text))


def heading_of(doc: dict, index: int) -> str:
    return "Mở bài" if index == INTRO else doc["outline"]["sections"][index]["heading"]


def other_headings(doc: dict, index: int) -> set[str]:
    return {s["heading"].strip().casefold() for i, s in enumerate(doc["outline"]["sections"]) if i != index}


def assemble(doc: dict, parts: list[Part], faq: list[dict], head: dict | None = None, links: list[dict] | None = None) -> dict:
    """A DraftDoc; parts not written yet are empty and listed as incomplete.

    `head` is the current article: its title, meta and slug may have been changed by the user.
    `links` are the links already chosen; they sit beside the text and are kept when one part is rewritten.
    """
    outline = doc["outline"]
    by_index = {p.index: p for p in parts}
    indexes = [INTRO, *range(len(outline["sections"]))]
    text = {i: by_index[i].text if i in by_index else "" for i in indexes}
    default_title = outline["titles"][doc["chosenTitle"]]
    head = head or {
        "title": default_title,
        "h1": (outline.get("h1") or "").strip() or default_title,
        "meta": outline["meta"],
        "slug": outline["slug"],
    }
    return {
        "draft": {
            "title": head["title"],
            "h1": head.get("h1") or head["title"],
            "meta": head["meta"],
            "slug": head["slug"],
            "focusKeyword": outline["focusKeyword"],
            "secondary": {s["heading"]: s["secondary"] for s in outline["sections"]},
            "intro": text[INTRO],
            "sections": [
                {"heading": s["heading"], "level": s["level"], "text": text[i], "sourceIds": s.get("sourceIds") or []}
                for i, s in enumerate(outline["sections"])
            ],
            "claims": [],
        },
        "faq": faq,
        "incomplete": [i for i in indexes if i not in by_index or not by_index[i].complete],
        # An unfinished article that is being completed keeps its links while their words are still there.
        "links": [link for link in doc.get("keptLinks") or [] if link["anchor"] in text.get(link["sectionIndex"], "")]
        if links is None else links,
    }


def parts_of(draft_doc: dict) -> list[Part]:
    draft = draft_doc["draft"]
    texts = {INTRO: draft["intro"], **{i: s["text"] for i, s in enumerate(draft["sections"])}}
    return [Part(i, t, i not in draft_doc["incomplete"]) for i, t in texts.items()]
