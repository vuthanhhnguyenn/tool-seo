"""Lượt biên tập cả bài: áp các sửa của model thẳng vào bài, sau khi code lọc bớt sửa không an toàn."""

import re
from collections import Counter
from dataclasses import replace

from writer.models import ReviewEdit
from writer.parts import Part

# Những điều chỉ được nói khi thông tin Hupuna có; biên tập không được tự thêm.
_NUMBER = re.compile(r"(?<!\w)\d+(?:[.,]\d+)?")
_UNIT = re.compile(r"\s*(µm|μm|microns?|micromet(?:er|re)s?|mm|cm|km|kg|mg|ml|lít|lit|l|g|gram|gam|mét|met|m|%|lớp|layer|ply|cuộn|cái|chiếc|tấm|lần|ngày|giờ|tháng|năm|tấn|phút)(?!\w)", re.IGNORECASE)
_NEGATION = re.compile(r"\b(không thể|không được|không phải|không|chưa|chẳng|chả|not|never|no)\b", re.IGNORECASE)
_PROMISE = re.compile(r"\b(cam kết|bảo đảm|bảo hành|miễn phí|đảm bảo)\b", re.IGNORECASE)
_PLACEHOLDER = re.compile(r"\[CẦN BỔ SUNG[^\]]*\]", re.IGNORECASE)


def _measurements(text: str) -> list[tuple[str, str | None]]:
    found = []
    for match in _NUMBER.finditer(text):
        unit = _UNIT.match(text, match.end())
        found.append((match.group().replace(",", "."), unit.group(1).casefold() if unit else None))
    return found


def _has_same_negation(quote: str, replacement: str) -> bool:
    wanted = [token.casefold() for token in _NEGATION.findall(quote)]
    available = [token.casefold() for token in _NEGATION.findall(replacement)]
    return Counter(wanted) == Counter(available)


def _same_promises(quote: str, replacement: str) -> bool:
    return Counter(token.casefold() for token in _PROMISE.findall(quote)) == Counter(
        token.casefold() for token in _PROMISE.findall(replacement)
    )


def _same_placeholders(quote: str, replacement: str) -> bool:
    return _PLACEHOLDER.findall(quote) == _PLACEHOLDER.findall(replacement)


def _preserves_measurements(quote: str, replacement: str) -> bool:
    return _measurements(quote) == _measurements(replacement)


def safe_fill(target: str, replacement: str, fact: str, placeholder: str | None = None) -> bool:
    marks = _PLACEHOLDER.findall(target)
    remaining = _PLACEHOLDER.findall(replacement)
    original = _PLACEHOLDER.sub("", target)
    filled = _PLACEHOLDER.sub("", replacement)
    original_numbers = Counter(_measurements(original))
    filled_numbers = Counter(_measurements(filled))
    available_numbers = original_numbers + Counter(_measurements(fact))
    original_negations = Counter(_NEGATION.findall(original.casefold()))
    filled_negations = Counter(_NEGATION.findall(filled.casefold()))
    available_negations = original_negations + Counter(_NEGATION.findall(fact.casefold()))
    return (
        bool(marks) and len(remaining) == len(marks) - 1
        and not (Counter(remaining) - Counter(marks))
        and (placeholder is None or (Counter(marks) - Counter(remaining)) == Counter([placeholder]))
        and original_numbers <= filled_numbers <= available_numbers
        and _same_promises(original, filled)
        and original_negations <= filled_negations <= available_negations
        and not re.search(r"[\r\n]", replacement.strip())
    )


def is_safe(edit: ReviewEdit, article_text: str, protected: tuple[str, ...] = (),
            invalid_measurements: tuple[str, ...] = ()) -> bool:
    """Accept only exact-quote edits that preserve factual tokens and protected spans."""
    if not edit.quote.strip() or not edit.replacement.strip() or edit.quote not in article_text:
        return False
    if edit.kind == "lap_y" and not _PLACEHOLDER.search(edit.quote):
        sentences = re.split(r"(?<=[.!?])\s+", edit.quote.strip())
        unique = list(dict.fromkeys(sentences))
        if len(unique) < len(sentences) and " ".join(unique) == edit.replacement.strip():
            return all(value.casefold() in edit.replacement.casefold() for value in protected)
    old_marks = _PLACEHOLDER.findall(edit.quote)
    new_marks = _PLACEHOLDER.findall(edit.replacement)
    correction = (
        edit.kind == "giong_van" and not old_marks and len(new_marks) == 1
        and not _measurements(edit.replacement)
        and len(_measurements(edit.quote)) == 1
        and not re.search(r"[.!?]\s+\S", edit.quote.strip())
        and any(edit.quote.strip().startswith(quote.strip()) for quote in invalid_measurements)
    )
    if not correction and not _preserves_measurements(edit.quote, edit.replacement):
        return False
    if not _has_same_negation(edit.quote, edit.replacement) or not _same_promises(edit.quote, edit.replacement):
        return False
    if not correction and not _same_placeholders(edit.quote, edit.replacement):
        return False
    return all(value.casefold() in edit.replacement.casefold() for value in protected)


def apply_edits(
    parts: list[Part],
    edits: list[ReviewEdit],
    keep: tuple[str, ...] = (),
    protected_by_section: dict[int, list[str]] | None = None,
    invalid_measurements: tuple[str, ...] = (),
    link_leads: set[str] | None = None,
) -> tuple[list[Part], list[ReviewEdit]]:
    """Apply unambiguous quote edits while retaining section facts and explicit protected spans."""
    texts = {p.index: p.text for p in parts}
    applied: list[ReviewEdit] = []
    for edit in edits:
        text = texts.get(edit.section_index)
        if text is None or edit.kind == "thieu_y" or text.count(edit.quote) != 1:
            continue
        protected = tuple(
            value for value in (protected_by_section or {}).get(edit.section_index, [])
            if value.casefold() in edit.quote.casefold()
        )
        repeated_elsewhere = (
            edit.kind == "lap_y" and not edit.replacement.strip() and not _PLACEHOLDER.search(edit.quote)
            and any(
                edit.quote.strip() in re.split(r"(?<=[.!?])\s+", other.strip())
                for index, other in texts.items() if index != edit.section_index
            )
        )
        isolated_link_lead = (
            edit.kind == "dai_dong" and not edit.replacement.strip() and edit.quote in (link_leads or ())
            and not _PLACEHOLDER.search(edit.quote)
            and not _measurements(edit.quote) and not _NEGATION.search(edit.quote) and not _PROMISE.search(edit.quote)
            and any(edit.quote == paragraph.strip() for paragraph in re.split(r"\n\s*\n", text))
        )
        if not repeated_elsewhere and not isolated_link_lead and not is_safe(edit, text, protected, invalid_measurements):
            continue
        changed = re.sub(r"\n{3,}", "\n\n", text.replace(edit.quote, edit.replacement.strip(), 1)).strip()
        if not changed:
            continue
        # Sửa không được làm mất từ khóa được giao: từ còn trong bài trước sửa thì phải còn sau sửa.
        protected_values = [*keep, *(protected_by_section or {}).get(edit.section_index, [])]
        if any(k.casefold() in text.casefold() and k.casefold() not in changed.casefold() for k in protected_values):
            continue
        texts[edit.section_index] = changed
        applied.append(edit)
    return [replace(p, text=texts[p.index]) for p in parts], applied
