"""Link vào bài: kiểm đề xuất của AI bằng code, giữ link còn hiệu lực, ghép link khi xuất."""

import re
import unicodedata
from typing import Literal

from pydantic import Field

from .models import Camel, DraftLink
from .parts import INTRO

__all__ = ["DraftLink", "FORBIDDEN_ANCHORS", "LinkPick", "LinkPicks", "Target", "apply_links", "check_picks", "live_links"]

FORBIDDEN_ANCHORS = ("tại đây", "xem thêm", "click", "bấm vào đây", "link", "ở đây")
MIN_WORDS, MAX_WORDS, PER_SECTION = 2, 8, 2
_MD_LINK = re.compile(r"\[[^\]]*\]\([^)]*\)")


class Target(Camel):
    id: str
    title: str
    url: str
    kind: Literal["post", "page", "product", "external"]


class LinkPick(Camel):
    section_index: int
    anchor: str
    target_id: str
    reason: str


class LinkPicks(Camel):
    links: list[LinkPick] = Field(max_length=8)


def _bare(s: str) -> str:
    s = unicodedata.normalize("NFD", s.lower())
    return "".join(c for c in s if not unicodedata.combining(c)).replace("đ", "d").strip()


_FORBIDDEN = {_bare(a) for a in FORBIDDEN_ANCHORS}


def _first_sentence_end(text: str) -> int:
    m = re.search(r"[.!?\n]", text)
    return m.end() if m else len(text)


def check_picks(
    picks: list[LinkPick],
    parts: dict[int, str],
    targets: list[Target],
    existing: list[DraftLink] | None = None,
    max_internal: int = 5,
    max_external: int = 2,
) -> list[tuple[LinkPick, Target]]:
    """The picks that obey every rule, in input order; anything the AI invented is dropped."""
    by_id = {t.id: t for t in targets}
    used_urls = {l.url for l in existing or []}
    per_section: dict[int, int] = {}
    spans: dict[int, list[tuple[int, int]]] = {}

    def take(index: int, anchor: str) -> None:
        pos = parts.get(index, "").find(anchor)
        if pos >= 0:
            spans.setdefault(index, []).append((pos, pos + len(anchor)))

    for l in existing or []:
        per_section[l.section_index] = per_section.get(l.section_index, 0) + 1
        take(l.section_index, l.anchor)
    internal = sum(link.kind == "internal" for link in existing or [])
    external = sum(link.kind == "external" for link in existing or [])
    kept: list[tuple[LinkPick, Target]] = []
    for p in picks:
        target = by_id.get(p.target_id)
        text = parts.get(p.section_index)
        if target is None or text is None or target.url in used_urls:
            continue
        pos = text.find(p.anchor)
        if pos < 0 or text.find(p.anchor, pos + 1) >= 0:
            continue
        if not MIN_WORDS <= len(p.anchor.split()) <= MAX_WORDS or _bare(p.anchor) in _FORBIDDEN:
            continue
        if p.section_index == INTRO and pos < _first_sentence_end(text):
            continue
        if per_section.get(p.section_index, 0) >= PER_SECTION:
            continue
        end = pos + len(p.anchor)
        if any(a < end and pos < b for a, b in spans.get(p.section_index, [])):
            continue
        is_external = target.kind == "external"
        if is_external and external >= max_external or not is_external and internal >= max_internal:
            continue
        external += is_external
        internal += not is_external
        used_urls.add(target.url)
        per_section[p.section_index] = per_section.get(p.section_index, 0) + 1
        spans.setdefault(p.section_index, []).append((pos, end))
        kept.append((p, target))
    return kept


def live_links(parts: dict[int, str], links: list[dict]) -> list[dict]:
    """Links whose anchor is still written in their section; the others silently fall away."""
    return [l for l in links if l["anchor"] in parts.get(l["sectionIndex"], "")]


def _quote_url(url: str) -> str:
    return url.replace(" ", "%20").replace("(", "%28").replace(")", "%29")


def apply_links(text: str, links: list[dict]) -> str:
    """Wrap the first free occurrence of each anchor in [anchor](url); `links` are this section's only."""
    for l in links:
        anchor = l["anchor"]
        taken = [m.span() for m in _MD_LINK.finditer(text)]
        start = 0
        while (pos := text.find(anchor, start)) >= 0:
            end = pos + len(anchor)
            if not any(a < end and pos < b for a, b in taken):
                text = f"{text[:pos]}[{anchor}]({_quote_url(l['url'])}){text[end:]}"
                break
            start = pos + 1
    return text
