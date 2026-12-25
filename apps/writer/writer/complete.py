"""Lượt bổ sung sau khi viết: thêm từ khóa chính, ví dụ và tên trang nội bộ còn thiếu, không thêm dữ kiện mới."""

import re
from collections import Counter
from collections.abc import Sequence
from dataclasses import replace

from pydantic import Field

from writer.context import tagged
from writer.knowledge import fold
from writer.links import Target, check_picks, deterministic_picks, page_name, strong_internal
from writer.models import Camel, DraftLink
from writer.parts import INTRO, Part
from writer.refine import _NEGATION, _PLACEHOLDER, _measurements, _same_promises

MIN_INTERNAL = 3
# Một câu sửa chỉ được dài thêm chừng này từ, để bài không phình ra vì chèn từ khóa.
MAX_ADDED_WORDS = 45
_DENSITY = re.compile(r"\((\d+) lần\), nên .*?tức (\d+)–(\d+) lần")
_LINK = re.compile(r"https?://|\]\(|<a\b", re.IGNORECASE)


class CompleteEdit(Camel):
    section_index: int
    quote: str
    replacement: str


class CompleteEdits(Camel):
    edits: list[CompleteEdit] = Field(max_length=16)


def missing_focus(report: dict) -> tuple[int, int] | None:
    """(số lần còn thiếu, số lần còn được thêm) của từ khóa chính, hoặc None khi mật độ không thấp."""
    for finding in report["findings"]:
        found = _DENSITY.search(finding["message"]) if finding["ruleId"] == "WR-65" else None
        if found:
            now, low, high = map(int, found.groups())
            return (low - now, high - now) if now < low else None
    return None


def complete_packet(parts: Sequence[Part], headings: dict[int, str], focus: str, report: dict,
                    pages: dict[int, list[str]]) -> str | None:
    """Phiếu việc của lượt bổ sung; None khi bài không thiếu gì."""
    gaps = []
    if density := missing_focus(report):
        gaps.append(f'Từ khóa chính "{focus}": thêm ít nhất {density[0]} lần, nhiều nhất {density[1]} lần, rải ra các mục')
    gaps += [f'Đoạn chung chung, cần một ví dụ hoặc tình huống cụ thể: "{f["quote"]}"'
             for f in report["findings"] if f["ruleId"] == "WR-68" and f.get("quote")]
    gaps += [f'Mục {index} cần nhắc trang: "{title}"' for index, titles in pages.items() for title in titles]
    if not gaps:
        return None
    body = "\n\n".join(f"[mục {p.index}] {'Mở bài' if p.index == INTRO else headings[p.index]}\n{p.text}" for p in parts)
    return tagged("du_lieu", body) + "\n\n" + tagged("con_thieu", "\n".join(f"- {gap}" for gap in gaps))


def _is_safe(edit: CompleteEdit, known: set, protected: Sequence[str]) -> bool:
    quote, new = edit.quote.strip(), edit.replacement.strip()
    if not quote or not new or quote == new or "\n" in new or "\n" in quote or _LINK.search(new):
        return False
    if quote.startswith(("|", "#")) or new.startswith(("|", "#")):
        return False
    if len(new.split()) > len(quote.split()) + MAX_ADDED_WORDS:
        return False
    before, after = Counter(_measurements(quote)), Counter(_measurements(new))
    if before - after or any(value not in known for value in after - before):
        return False
    lost = Counter(_NEGATION.findall(quote.casefold())) - Counter(_NEGATION.findall(new.casefold()))
    if lost or not _same_promises(quote, new) or _PLACEHOLDER.findall(quote) != _PLACEHOLDER.findall(new):
        return False
    return all(value.casefold() in new.casefold() for value in protected if value.casefold() in quote.casefold())


def apply_complete(parts: list[Part], edits: Sequence[CompleteEdit],
                   protected: dict[int, list[str]] | None = None) -> tuple[list[Part], int]:
    """Áp các câu bổ sung an toàn; số chỉ được lấy lại từ chính bài, không có số mới."""
    texts = {p.index: p.text for p in parts}
    known = {value for text in texts.values() for value in _measurements(text)}
    applied = 0
    for edit in edits:
        text = texts.get(edit.section_index)
        if text is None or text.count(edit.quote) != 1:
            continue
        if not _is_safe(edit, known, (protected or {}).get(edit.section_index, [])):
            continue
        texts[edit.section_index] = text.replace(edit.quote, edit.replacement.strip(), 1)
        applied += 1
    return [replace(p, text=texts[p.index]) for p in parts], applied


def focus_uses(focus: str, total_words: int, count: int) -> list[int]:
    """Số lần mỗi mục nên dùng nguyên văn từ khóa chính để cả bài đạt khoảng 0,7%."""
    if count <= 0 or len(focus.split()) < 3:
        return [0] * max(count, 0)
    need = max(1, round(total_words * 0.007) - 1)  # Mở bài đã dùng một lần.
    each, extra = divmod(need, count)
    return [min(3, each + (index < extra)) for index in range(count)]


def topic_overlap(text: str, title: str) -> int:
    words = [{w for w in re.findall(r"\w+", fold(value)) if len(w) >= 3} for value in (text, title)]
    return len(words[0] & words[1])


# Câu dẫn chỉ nói "liên quan": trang đích thường cùng chủ đề chứ không nói đúng phần đang đọc.
_READING = ("Bạn có thể đọc thêm bài {}.", "Phần này có ở bài {}.")
_PRODUCT = "Bạn có thể xem quy cách {} tại Hupuna."


def append_sentence(text: str, sentence: str) -> str | None:
    """Thêm câu thành một dòng riêng sau đoạn văn cuối cùng của mục, để không chen vào ý đang nói; None khi mục không có đoạn văn hợp."""
    paragraphs = text.split("\n\n")
    for index in range(len(paragraphs) - 1, -1, -1):
        body = paragraphs[index].rstrip()
        if body.endswith(".") and not re.match(r"\s*(?:\||#|[-*]\s|\d+[.)]\s)", body) and "\n" not in body.strip():
            return "\n\n".join([*paragraphs[:index], body, sentence, *paragraphs[index + 1:]])
    return None


def add_reading_line(text: str, title: str, turn: int = 0, product: bool = False) -> str | None:
    """Thêm câu dẫn tới một trang; None khi tên trang quá ngắn hoặc mục không có đoạn văn hợp."""
    name = page_name(title)
    if len(name.split()) < 3:
        return None
    return append_sentence(text, (_PRODUCT if product else _READING[turn % len(_READING)]).format(name))


def fill_internal_links(content: dict, targets: Sequence[dict], focus: str) -> dict:
    """Bài viết xong mà thiếu link nội bộ: gắn vào chữ đã có, không có chữ hợp thì thêm một câu dẫn."""
    links = list(content.get("links") or [])
    sections = [dict(section) for section in content["draft"]["sections"]]
    used = {link["url"].rstrip("/") for link in links}
    count = sum(link["kind"] == "internal" for link in links)
    for raw in targets:
        if count >= MIN_INTERNAL:
            break
        if raw["url"].rstrip("/") in used:
            continue
        target = Target(id=raw["targetId"], title=raw["title"], url=raw["url"], kind=raw["kind"])
        ranked = sorted(range(len(sections)), key=lambda i: (
            sum(link["sectionIndex"] == i for link in links), -topic_overlap(f"{sections[i]['heading']} {sections[i]['text']}", target.title)))
        for index in ranked:
            text = sections[index]["text"]
            if topic_overlap(f"{sections[index]['heading']} {text}", target.title) < 2:
                continue
            for candidate in (text, add_reading_line(text, target.title, count, target.kind == "product")):
                if candidate is None:
                    continue
                picks = check_picks(deterministic_picks({index: candidate}, {index: [target]}), {index: candidate}, [target],
                                    [DraftLink.model_validate(link) for link in links])
                found = [{"kind": "internal", "anchor": pick.anchor, "title": target.title, "url": target.url} for pick, _ in picks]
                if strong_internal(found, focus):
                    sections[index]["text"] = candidate
                    links.append({"sectionIndex": index, "anchor": found[0]["anchor"], "url": target.url, "kind": "internal"})
                    used.add(target.url.rstrip("/"))
                    count += 1
                    break
            else:
                continue
            break
    return {**content, "draft": {**content["draft"], "sections": sections}, "links": links}
