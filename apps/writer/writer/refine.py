"""Lượt biên tập cả bài: áp các sửa của model thẳng vào bài, sau khi code lọc bớt sửa không an toàn."""

import re
from dataclasses import replace

from writer.models import ReviewEdit
from writer.parts import Part

# Những điều chỉ được nói khi thông tin Hupuna có; biên tập không được tự thêm.
PROMISES = ("cam kết", "bảo đảm", "bảo hành", "miễn phí", "đảm bảo")
_NUMBER = re.compile(r"\d+(?:[.,]\d+)?")


def _numbers(text: str) -> set[str]:
    return set(_NUMBER.findall(text))


def is_safe(edit: ReviewEdit, article_text: str) -> bool:
    """Sửa chỉ được cắt, gọn hoặc nối ý đã có: không thêm số, cam kết hay bỏ chỗ [CẦN BỔ SUNG]."""
    if not edit.quote.strip() or edit.quote not in article_text:
        return False
    if not _numbers(edit.replacement) <= _numbers(article_text):
        return False
    quote, new = edit.quote.casefold(), edit.replacement.casefold()
    if any(p in new and p not in quote for p in PROMISES):
        return False
    return "[CẦN BỔ SUNG" not in edit.quote or "[CẦN BỔ SUNG" in edit.replacement


def apply_edits(parts: list[Part], edits: list[ReviewEdit], keep: tuple[str, ...] = ()) -> tuple[list[Part], list[ReviewEdit]]:
    """Các phần sau khi sửa và danh sách sửa đã áp. Sửa không khớp nguyên văn hoặc không an toàn thì bỏ."""
    texts = {p.index: p.text for p in parts}
    applied: list[ReviewEdit] = []
    for edit in edits:
        text = texts.get(edit.section_index)
        if text is None or edit.quote not in text:
            continue
        whole = "\n\n".join(texts.values())
        if not is_safe(edit, whole):
            continue
        added = f"{edit.quote} {edit.replacement}" if edit.kind == "thieu_y" else edit.replacement
        changed = re.sub(r"\n{3,}", "\n\n", text.replace(edit.quote, added.strip(), 1)).strip()
        # Sửa không được làm mất từ khóa được giao: từ còn trong bài trước sửa thì phải còn sau sửa.
        after = "\n\n".join({**texts, edit.section_index: changed}.values()).casefold()
        if any(k.casefold() in whole.casefold() and k.casefold() not in after for k in keep):
            continue
        texts[edit.section_index] = changed
        applied.append(edit)
    return [replace(p, text=texts[p.index]) for p in parts], applied
