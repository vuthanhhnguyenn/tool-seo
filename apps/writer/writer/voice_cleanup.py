"""Deterministic voice cleanup: invisible characters and a small, conservative replacement table."""

import json
import re
from functools import lru_cache

from writer.prompts import PROMPT_DIR

_DELETE = re.compile("[\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]")
_SPACES = re.compile("[\u00a0\u2000-\u200a]")
_PROTECTED = re.compile(r"\[CẦN BỔ SUNG:[^\]]*\]", re.IGNORECASE)


def strip_invisible(text: str) -> str:
    """Zero-width and direction marks go; exotic spaces become plain ones. A joiner between emoji (U+200D) stays."""
    return _SPACES.sub(" ", _DELETE.sub("", text))


@lru_cache(maxsize=1)
def _table() -> list[tuple[re.Pattern, str, str]]:
    rows = json.loads((PROMPT_DIR / "voice-replacements.json").read_text(encoding="utf-8"))
    return [(re.compile(r["pattern"], re.IGNORECASE), r["replacement"], r["label"]) for r in rows]


def _kept_spans(text: str, keep: tuple[str, ...]) -> list[tuple[int, int]]:
    low = text.lower()
    spans = []
    for word in keep:
        word = word.strip().lower()
        start = low.find(word) if word else -1
        while start >= 0:
            spans.append((start, start + len(word)))
            start = low.find(word, start + 1)
    return spans


def _apply(piece: str, pattern: re.Pattern, replacement: str, label: str,
           keep: tuple[str, ...], changes: list[str]) -> str:
    """Replace from the right so earlier offsets stay valid; touch only the match site."""
    kept = _kept_spans(piece, keep)
    for m in reversed(list(pattern.finditer(piece))):
        if any(a < m.end() and m.start() < b for a, b in kept):
            continue
        left, right = piece[:m.start()], piece[m.end():]
        new = m.expand(replacement)
        if not new and left.endswith(" ") and right.startswith(" "):
            right = right[1:]
        tail = new + right
        sentence_start = not left.strip() or re.search(r"[.!?]\s+$", left)
        if sentence_start and m.group(0).lstrip()[:1].isupper() and tail:
            tail = tail[0].upper() + tail[1:]
        piece = left + tail
        changes.append(label)
    return piece


def _clean_line(line: str, changes: list[str], keep: tuple[str, ...]) -> str:
    # Placeholders are cut out, cleaned around, then put back untouched.
    pieces = _PROTECTED.split(line)
    placeholders = _PROTECTED.findall(line)
    cleaned = []
    for piece in pieces:
        for pattern, replacement, label in _table():
            piece = _apply(piece, pattern, replacement, label, keep, changes)
        cleaned.append(piece)
    joined = cleaned[0]
    for placeholder, piece in zip(placeholders, cleaned[1:]):
        joined += placeholder + piece
    return joined


def clean_voice(text: str, keep: list[str] | tuple[str, ...] = ()) -> tuple[str, list[str]]:
    """keep: keywords the article was given; a replacement never touches them."""
    changes: list[str] = []
    keep = tuple(keep)
    lines = strip_invisible(text).split("\n")
    cleaned = []
    for line in lines:
        trimmed = line.lstrip()
        if trimmed.startswith("|"):
            cleaned.append(line)
            continue
        if trimmed and trimmed != line and not trimmed.startswith(("-", "*")) and not re.match(r"^\d+[.)]\s", trimmed):
            line = trimmed
            changes.append("khoảng trắng đầu dòng")
        cleaned.append(_clean_line(line, changes, keep))
    return "\n".join(cleaned), changes
