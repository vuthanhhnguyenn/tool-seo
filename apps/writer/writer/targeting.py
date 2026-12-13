"""UTF-16 finding target resolution shared with the Nest rules API."""

import hashlib
import re


def _plain(value):
    return value.model_dump(by_alias=True, exclude_none=True) if hasattr(value, "model_dump") else value


def _article_and_faq(doc: dict) -> tuple[dict, list[dict]]:
    value = _plain(doc)
    return value.get("draft", value), value.get("faq", [])


def _surfaces(doc: dict) -> list[dict]:
    draft, faq = _article_and_faq(doc)
    out = [
        {"field": "title", "text": draft.get("title", "")},
        {"field": "h1", "text": draft.get("h1", "")},
        {"field": "meta", "text": draft.get("meta", "")},
        {"field": "slug", "text": draft.get("slug", "")},
        {"field": "intro", "text": draft.get("intro", "")},
    ]
    for index, section in enumerate(draft.get("sections", [])):
        out.extend((
            {"field": "heading", "index": index, "text": section.get("heading", "")},
            {"field": "section", "index": index, "text": section.get("text", "")},
        ))
    for index, item in enumerate(faq):
        out.extend((
            {"field": "faqQuestion", "index": index, "text": item.get("question", "")},
            {"field": "faqAnswer", "index": index, "text": item.get("answer", "")},
        ))
    return out


def utf16_length(text: str) -> int:
    return len(text.encode("utf-16-le", "surrogatepass")) // 2


def utf16_offset_to_index(text: str, offset: int, *, round_up: bool | None = None) -> int | None:
    """Convert a UTF-16 offset to a Python index; reject offsets inside a surrogate pair."""
    if offset < 0:
        return None
    units = 0
    for index, char in enumerate(text):
        if units == offset:
            return index
        next_units = units + (2 if ord(char) > 0xFFFF else 1)
        if units < offset < next_units:
            if round_up is None:
                return None
            return index + 1 if round_up else index
        units = next_units
    return len(text) if units == offset else None


def resolve_range(text: str, start: int, end: int, selection: str) -> tuple[int, int] | None:
    """Resolve a nonempty, exact selection on the LF-normalized text."""
    if start >= end:
        return None
    left = utf16_offset_to_index(text, start)
    right = utf16_offset_to_index(text, end)
    if left is None or right is None or text[left:right] != selection:
        return None
    return left, right


def _context(text: str, start: int, end: int) -> dict[str, str]:
    start_units = utf16_length(text[:start])
    end_units = utf16_length(text[:end])
    left = utf16_offset_to_index(text, max(0, start_units - 64), round_up=True)
    right = utf16_offset_to_index(text, min(utf16_length(text), end_units + 64), round_up=False)
    return {"before": text[left:start], "after": text[end:right]}


def _make_target(surface: dict, text: str, start: int, end: int) -> dict:
    start_units = utf16_length(text[:start])
    end_units = utf16_length(text[:end])
    return {
        "field": surface["field"],
        **({"index": surface["index"]} if "index" in surface else {}),
        "start": start_units,
        "end": end_units,
        "fingerprint": hashlib.sha256(text.encode("utf-8")).hexdigest(),
        "context": _context(text, start, end),
    }


def _collect(doc: dict, needle: str) -> list[dict]:
    if not needle:
        return []
    found = []
    for surface in _surfaces(doc):
        text = surface["text"]
        start = text.find(needle)
        while start >= 0:
            found.append(_make_target(surface, text, start, start + len(needle)))
            start = text.find(needle, start + 1)
    return found


def _quote_candidates(doc: dict, quote: str) -> list[dict]:
    shortened = re.sub(r"(?:…|\.{3})\s*$", "", quote).rstrip()
    if shortened and shortened != quote:
        prefix = _collect(doc, shortened)
        if prefix:
            return prefix
    return _collect(doc, quote)


def find_target_candidates(doc: dict, quote: str) -> list[dict]:
    return _quote_candidates(doc, quote)


def resolve_finding_target(doc: dict, finding: dict) -> dict:
    quote = finding.get("quote")
    if not quote:
        return {"kind": "missing"}
    candidates = _quote_candidates(doc, quote)
    if len(candidates) == 1:
        return {"kind": "located", "target": candidates[0]}
    return {"kind": "ambiguous", "candidates": candidates} if candidates else {"kind": "missing"}


def _surface_for_target(doc: dict, target: dict) -> dict | None:
    target = _plain(target)
    for surface in _surfaces(doc):
        if surface["field"] == target.get("field") and surface.get("index") == target.get("index"):
            return surface
    return None


def verify_finding_target(doc: dict, target: dict, quote: str | None) -> dict | None:
    """Return the exact surface and Python range only if the UTF-16 target is still current."""
    if not quote:
        return None
    target = _plain(target)
    surface = _surface_for_target(doc, target)
    if not surface:
        return None
    text = surface["text"]
    start = target.get("start")
    end = target.get("end")
    if not isinstance(start, int) or not isinstance(end, int) or end <= start:
        return None
    py_start = utf16_offset_to_index(text, start)
    py_end = utf16_offset_to_index(text, end)
    if py_start is None or py_end is None:
        return None
    selected = text[py_start:py_end]
    if selected != quote:
        shortened = re.sub(r"(?:…|\.{3})\s*$", "", quote).rstrip()
        if not shortened or selected != shortened:
            return None
    expected = _make_target(surface, text, py_start, py_end)
    for key in ("field", "index", "start", "end", "fingerprint", "context"):
        if expected.get(key) != target.get(key):
            return None
    return {"field": surface["field"], "index": surface.get("index"), "text": text, "start": py_start, "end": py_end}


def same_target(left: dict | None, right: dict | None) -> bool:
    if not left or not right:
        return False
    return _plain(left) == _plain(right)


def same_target_context(left: dict, right: dict) -> bool:
    return (
        left.get("field") == right.get("field")
        and left.get("context") == right.get("context")
    )


def apply_skip_targets(report: dict, doc: dict, skips: list[dict]) -> dict:
    """Restore a user-selected target onto a fresh rule result that was ambiguous by quote."""
    result = {**report, "findings": [dict(finding) for finding in report.get("findings", [])]}
    for skip in skips:
        target = skip.get("target")
        quote = skip.get("quote")
        if not target or not quote or not verify_finding_target(doc, target, quote):
            continue
        indexes = [
            index for index, finding in enumerate(result["findings"])
            if finding["ruleId"] == skip["ruleId"]
            and (finding.get("quote") or "") == quote
        ]
        if len(indexes) == 1 and not result["findings"][indexes[0]].get("target"):
            result["findings"][indexes[0]]["target"] = target
    return result


def target_part_index(target: dict) -> int | None:
    target = _plain(target)
    if target.get("field") == "intro":
        return -1
    if target.get("field") == "section" and isinstance(target.get("index"), int):
        return target["index"]
    return None
