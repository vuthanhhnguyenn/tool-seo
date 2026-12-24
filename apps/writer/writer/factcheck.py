"""Đối chiếu bài viết xong với dữ liệu sản phẩm: AI chỉ ra chỗ sai, code chỉ nhận sửa không thêm số lạ."""

import re
from collections.abc import Sequence
from dataclasses import replace

from writer.complete import CompleteEdit
from writer.context import tagged
from writer.parts import INTRO, Part
from writer.refine import _PLACEHOLDER, _PROMISE

FAQ_START = 1000
_LINK = re.compile(r"https?://|\]\(|<a\b", re.IGNORECASE)
_VALUE = re.compile(
    r"(?<![\w.,])(\d+(?:[.,]\d+)*)(?:\s*(?:-|–|đến)\s*(\d+(?:[.,]\d+)*))?\s*"
    r"(kg|gsm|mic|micron|µm|mm|cm|m|%|lớp|vòng|đồng|vnđ|đ|₫)(?!\w)", re.IGNORECASE)
_UNITS = {"micron": "mic", "µm": "mic", "đồng": "đ", "vnđ": "đ", "₫": "đ"}


def _number(text: str) -> str:
    """"12.000" là mười hai nghìn, "1,5" và "1.5" là một rưỡi."""
    return re.sub(r"[.,](?=\d{3}(?:\D|$))", "", text).replace(",", ".")


def measures(text: str) -> dict[tuple[str, str], str]:
    """Mỗi số đo và cách viết của nó trong bài; "15–20 mic" là hai số đo."""
    found = {}
    for match in _VALUE.finditer(text):
        unit = match[3].casefold()
        for value in filter(None, (match[1], match[2])):
            found.setdefault((_number(value), _UNITS.get(unit, unit)), match[0])
    return found


def _known(source: str) -> tuple[set, set]:
    # Bảng của trang sản phẩm hay ghi đơn vị ở tiêu đề cột, nên số trần cũng tính là có nguồn.
    return set(measures(source)), {_number(n) for n in re.findall(r"\d+(?:[.,]\d+)*", source)}


def unsupported(text: str, source: str) -> list[str]:
    values, numbers = _known(source)
    return list(dict.fromkeys(raw for key, raw in measures(text).items() if key not in values and key[0] not in numbers))


def factcheck_packet(parts: Sequence[Part], headings: dict[int, str], faq: Sequence[dict], source: str) -> str:
    blocks = [f"[mục {p.index}] {'Mở bài' if p.index == INTRO else headings[p.index]}\n{p.text}" for p in parts]
    blocks += [f"[mục {FAQ_START + i}] {item['question']}\n{item['answer']}" for i, item in enumerate(faq)]
    body = "\n\n".join(blocks)
    return tagged("du_lieu", body) + "\n\n" + tagged("so_chua_co_nguon", "; ".join(unsupported(body, source)) or "(không có)")


def _allowed(edit: CompleteEdit, source: str) -> bool:
    quote, new = edit.quote.strip(), edit.replacement.strip()
    if not quote or not new or quote == new or "\n" in quote or "\n" in new or _LINK.search(new):
        return False
    if quote.startswith("|") != new.startswith("|") or quote.count("|") != new.count("|"):
        return False
    if _PLACEHOLDER.findall(quote) != _PLACEHOLDER.findall(new) or len(_PROMISE.findall(new)) > len(_PROMISE.findall(quote)):
        return False
    return not unsupported(new, f"{source}\n{quote}")


def apply_factcheck(parts: list[Part], faq: list[dict], edits: Sequence[CompleteEdit],
                    source: str) -> tuple[list[Part], list[dict], int]:
    texts = {p.index: p.text for p in parts} | {FAQ_START + i: item["answer"] for i, item in enumerate(faq)}
    applied = 0
    for edit in edits:
        text = texts.get(edit.section_index)
        if text is None or text.count(edit.quote) != 1 or not _allowed(edit, source):
            continue
        texts[edit.section_index] = text.replace(edit.quote, edit.replacement.strip(), 1)
        applied += 1
    return ([replace(p, text=texts[p.index]) for p in parts],
            [{**item, "answer": texts[FAQ_START + i]} for i, item in enumerate(faq)], applied)
