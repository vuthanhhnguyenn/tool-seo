"""Link vào bài: kiểm đề xuất của AI bằng code, giữ link còn hiệu lực, ghép link khi xuất."""

import re
import unicodedata
from typing import Literal

from pydantic import Field

from .models import Camel, DraftLink
from .parts import INTRO

__all__ = [
    "DraftLink", "FORBIDDEN_ANCHORS", "LinkPick", "LinkPicks", "Target", "apply_links",
    "check_picks", "deterministic_picks", "live_links", "page_name", "position_for_anchor", "same_topic", "strong_internal",
]

FORBIDDEN_ANCHORS = ("tại đây", "xem thêm", "click", "bấm vào đây", "link", "ở đây")
MIN_WORDS, MAX_WORDS, PER_SECTION = 2, 8, 2
# Tên trọn vẹn của trang đích được dài hơn: cắt ngang thì anchor cụt nghĩa.
MAX_NAME_WORDS = 16
_MD_LINK = re.compile(r"\[[^\]]*\]\([^)]*\)")
_PLACEHOLDER = re.compile(r"\[CẦN BỔ SUNG:[^\]]*\]", re.IGNORECASE)
_HEADING = re.compile(r"(?m)^[ \t]*#{1,6}[ \t]+[^\n]*")
_TABLE_ROW = re.compile(r"(?m)^[ \t]*\|[^\n]*\|[ \t]*")


class Target(Camel):
    omit_when_none = ("summary", "purpose", "evidence_id")

    id: str
    title: str
    url: str
    kind: Literal["post", "page", "product", "external"]
    summary: str | None = None
    purpose: str | None = None
    evidence_id: str | None = None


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
# Chữ có ở mọi tiêu đề bài: một cụm chỉ gồm các chữ này không nói trang đích là gì ("địa chỉ", "công dụng").
_EMPTY_ACCENTED = set((
    "địa chỉ công dụng tái sử hướng dẫn cách lựa chọn giá rẻ tốt chất lượng mua bán ở đâu là gì có thể bạn "
    "nên hay không các loại những và của trong cho theo với được phù hợp đúng tối ưu chi phí bật mí mách "
    "đúng ưu điểm nhược đặc lợi ích quan trọng cần thiết hiện nay uy tín tại khi để"
).split())
_EMPTY_WORDS = {_bare(w) for w in _EMPTY_ACCENTED}
# Cụm dừng ở các chữ này là bị cắt giữa chừng ("xốp nổ đúng" của "đúng cách").
# So cả dấu: "khí" của "bóng khí" không phải chữ "khi".
_DANGLING = set("đúng và của trong cho theo với được các những có để khi là hay nên không cách tối bán mua".split())
STRONG_WORDS = 3
_TOPIC_EMPTY = _EMPTY_ACCENTED | set("tiêu chuẩn sản phẩm kích thước quy trình bảng thông số "
    "phổ biến thường gặp nhất gợi ý bài viết so sánh tổng hợp chi tiết sử dụng dùng nhiều mới các bước vì sao tại nào".split())


def words_as_typed(text: str, typed: str) -> set[str]:
    """Các chữ của `text`, giữ dấu để "giày" khác "giấy"; từ khóa gõ không dấu thì so không dấu."""
    plain = _bare(typed) == unicodedata.normalize("NFC", typed.lower()).strip()
    return set(re.findall(r"\w+", _bare(text) if plain else unicodedata.normalize("NFC", text.lower())))


def same_topic(title: str, keywords: list[str]) -> bool:
    """Trang đích chung ít nhất hai chữ có nghĩa với từ khóa chính (đứng đầu), ba chữ với từ khóa phụ, hoặc đủ mọi chữ của từ khóa ngắn.
    Chung một chữ thì chưa đủ: "chích bông" không dẫn sang trang "bóng đèn"."""
    for order, keyword in enumerate(keywords):
        empty = {word for text in _TOPIC_EMPTY for word in words_as_typed(text, keyword)}
        own = words_as_typed(keyword, keyword) - empty
        # Từ khóa phụ dài kéo theo chữ lạ ("túi khí giấy kraft" không dẫn sang "cách làm túi giấy") nên phải trùng nhiều hơn.
        if own and len(own & words_as_typed(title, keyword)) >= min(3 if order else 2, len(own)):
            return True
    return False


def _dangling(phrase: str) -> bool:
    return phrase.lower().split()[-1] in _DANGLING


def _topic_words(anchor: str) -> int:
    return sum(word not in _EMPTY_WORDS for word in _bare(anchor).split())


def _names_target(anchor: str, title: str) -> bool:
    return set(_bare(anchor).split()) - _EMPTY_WORDS <= set(re.findall(r"\w+", _bare(title)))


def page_name(title: str) -> str:
    """Tên trang bỏ phần đuôi: "Màng PE là gì? Công dụng" còn "Màng PE là gì"."""
    return re.split(r"\s[-–|]\s|[,:?!.–|]", title)[0].strip()


def _is_name(anchor: str, title: str) -> bool:
    return anchor.lower() == page_name(title).lower() and len(anchor.split()) <= MAX_NAME_WORDS


def strong_internal(suggestions: list[dict], focus_keyword: str, own_url: str | None = None) -> list[dict]:
    """Suggestions safe to insert without asking: internal, 3+ words with a real topic that all appear in the target's
    title (so "hộp 3 lớp" never opens the 5-layer page), and not the article's own keyword."""
    own = (own_url or "").rstrip("/")
    return [s for s in suggestions
            if s.get("kind") == "internal" and len(s["anchor"].split()) >= STRONG_WORDS
            and _topic_words(s["anchor"]) >= 2 and _names_target(s["anchor"], s.get("title") or "") and _bare(s["anchor"]) != _bare(focus_keyword)
            and s["url"].rstrip("/") != own]


def _utf16_offset(text: str, offset: int) -> int | None:
    units = 0
    for index, char in enumerate(text):
        if units == offset:
            return index
        units += 2 if ord(char) > 0xFFFF else 1
    return len(text) if units == offset else None


def _utf16_range(text: str, start: int, end: int) -> tuple[int, int]:
    return len(text[:start].encode("utf-16-le")) // 2, len(text[:end].encode("utf-16-le")) // 2


def _occurrences(text: str, anchor: str) -> list[tuple[int, int]]:
    if not anchor:
        return []
    spans, start = [], 0
    while (position := text.find(anchor, start)) >= 0:
        spans.append((position, position + len(anchor)))
        start = position + 1
    return spans


def _blocked(text: str, start: int, end: int) -> bool:
    for pattern in (_MD_LINK, _PLACEHOLDER, _HEADING, _TABLE_ROW):
        if any(left < end and start < right for left, right in (match.span() for match in pattern.finditer(text))):
            return True
    return False


def _sentence_quote(text: str, start: int, end: int) -> str:
    left = max((text.rfind(mark, 0, start) for mark in ".!?\n"), default=-1) + 1
    right = min((position for mark in ".!?\n" if (position := text.find(mark, end)) >= 0), default=len(text))
    if right < len(text) and text[right] != "\n":
        right += 1
    return text[left:right].strip()


def _resolve_span(text: str, link: dict) -> tuple[int, int] | None:
    anchor = link.get("anchor", "")
    quote = link.get("quote") or ""
    start, end = link.get("start"), link.get("end")
    if isinstance(start, int) and isinstance(end, int):
        left, right = _utf16_offset(text, start), _utf16_offset(text, end)
        if left is not None and right is not None and right > left and text[left:right] == anchor:
            if not quote or quote in text:
                return left, right
    if quote and anchor in quote:
        quote_at = text.find(quote)
        if quote_at >= 0 and text.find(quote, quote_at + 1) < 0 and quote.count(anchor) == 1:
            left = quote_at + quote.find(anchor)
            return left, left + len(anchor)
        return None
    if start is not None or end is not None:
        return None
    matches = _occurrences(text, anchor)
    return matches[0] if len(matches) == 1 else None


def position_for_anchor(text: str, anchor: str) -> dict | None:
    """Return a unique, safe anchor location as UTF-16 offsets plus its sentence context."""
    matches = _occurrences(text, anchor)
    if len(matches) != 1:
        return None
    start, end = matches[0]
    if _blocked(text, start, end):
        return None
    start16, end16 = _utf16_range(text, start, end)
    return {"start": start16, "end": end16, "quote": _sentence_quote(text, start, end)}


def _first_sentence_end(text: str) -> int:
    match = re.search(r"[.!?\n]", text)
    return match.end() if match else len(text)


def check_picks(
    picks: list[LinkPick],
    parts: dict[int, str],
    targets: list[Target],
    existing: list[DraftLink] | None = None,
    max_internal: int = 5,
    max_external: int = 2,
    targets_by_section: dict[int, list[Target]] | None = None,
) -> list[tuple[LinkPick, Target]]:
    """The picks that obey every rule, in input order; anything the AI invented is dropped."""
    by_id = {target.id: target for target in targets}
    used_urls = {link.url for link in existing or []}
    per_section: dict[int, int] = {}
    spans: dict[int, list[tuple[int, int]]] = {}

    for link in existing or []:
        index = link.section_index
        per_section[index] = per_section.get(index, 0) + 1
        text = parts.get(index, "")
        span = _resolve_span(text, link.model_dump(by_alias=True)) if text else None
        if span:
            spans.setdefault(index, []).append(span)
    internal = sum(link.kind == "internal" for link in existing or [])
    external = sum(link.kind == "external" for link in existing or [])
    kept: list[tuple[LinkPick, Target]] = []

    for pick in picks:
        if targets_by_section is None:
            target = by_id.get(pick.target_id)
        else:
            target = next((item for item in targets_by_section.get(pick.section_index, [])
                           if item.id == pick.target_id), None)
        text = parts.get(pick.section_index)
        if target is None or text is None or target.url in used_urls:
            continue
        matches = _occurrences(text, pick.anchor)
        if len(matches) != 1:
            continue
        start, end = matches[0]
        if _blocked(text, start, end):
            continue
        named = _is_name(pick.anchor, target.title)
        if (not MIN_WORDS <= len(pick.anchor.split()) <= (MAX_NAME_WORDS if named else MAX_WORDS) or _bare(pick.anchor) in _FORBIDDEN
                or _topic_words(pick.anchor) == 0 or (not named and _dangling(pick.anchor))):
            continue
        if pick.section_index == INTRO and start < _first_sentence_end(text):
            continue
        if per_section.get(pick.section_index, 0) >= PER_SECTION:
            continue
        if any(left < end and start < right for left, right in spans.get(pick.section_index, [])):
            continue
        is_external = target.kind == "external"
        if (is_external and external >= max_external) or (not is_external and internal >= max_internal):
            continue
        external += is_external
        internal += not is_external
        used_urls.add(target.url)
        per_section[pick.section_index] = per_section.get(pick.section_index, 0) + 1
        spans.setdefault(pick.section_index, []).append((start, end))
        kept.append((pick, target))
    return kept


def deterministic_picks(parts: dict[int, str], targets_by_section: dict[int, list[Target]]) -> list[LinkPick]:
    """Find existing exact title phrases; never invent anchor text or move a target to another section."""
    picks = []
    for index, targets in targets_by_section.items():
        text = parts.get(index, "")
        for target in targets:
            name = page_name(target.title)
            whole = re.search(rf"(?<!\w){re.escape(name)}(?!\w)", text, re.IGNORECASE) if len(name.split()) >= STRONG_WORDS else None
            if whole and _is_name(whole.group(), target.title) and len(_occurrences(text, whole.group())) == 1 and not _blocked(text, *whole.span()):
                picks.append(LinkPick(section_index=index, anchor=whole.group(), target_id=target.id,
                                      reason="Tên trang đích xuất hiện trọn vẹn trong mục này."))
                continue
            words = target.title.split()
            for size in range(min(MAX_WORDS, len(words)), MIN_WORDS - 1, -1):
                anchor = None
                for offset in range(len(words) - size + 1):
                    phrase = " ".join(words[offset:offset + size])
                    match = re.search(rf"(?<!\w){re.escape(phrase)}(?!\w)", text, re.IGNORECASE)
                    if (match and _topic_words(phrase) and not _dangling(phrase)
                            and len(_occurrences(text, match.group())) == 1 and not _blocked(text, *match.span())):
                        anchor = match.group()
                        break
                if anchor:
                    picks.append(LinkPick(section_index=index, anchor=anchor, target_id=target.id,
                                          reason="Tên trang đích xuất hiện trong câu phù hợp với mục này."))
                    break
    # The fullest name wins: "hộp carton nắp gài" must not lose its place to another page's "hộp carton".
    return sorted(picks, key=lambda pick: -len(pick.anchor.split()))


def live_links(parts: dict[int, str], links: list[dict], section_ids: dict[int, str] | None = None) -> list[dict]:
    """Links whose exact location or unique legacy anchor is still written in its section."""
    index_by_id = {section_id: index for index, section_id in (section_ids or {}).items()}
    live = []
    for link in links:
        section_id = link.get("sectionId")
        if section_id and section_ids:
            index = index_by_id.get(section_id)
        else:
            index = link.get("sectionIndex")
        if not isinstance(index, int) or index not in parts:
            continue
        text = parts[index]
        span = _resolve_span(text, link)
        if span is None or _blocked(text, *span):
            continue
        normalized = dict(link, sectionIndex=index)
        if section_id and section_ids:
            normalized["sectionId"] = section_id
        if any(key in link for key in ("sectionId", "targetId", "start", "end", "quote", "versionId", "title")):
            normalized.update(dict(zip(("start", "end"), _utf16_range(text, *span))))
            normalized["quote"] = link.get("quote") or _sentence_quote(text, *span)
        live.append(normalized)
    return live


def _quote_url(url: str) -> str:
    return url.replace(" ", "%20").replace("(", "%28").replace(")", "%29")


def apply_links(text: str, links: list[dict]) -> str:
    """Wrap saved locations; a positionless legacy link uses its first free occurrence."""
    taken = [match.span() for match in _MD_LINK.finditer(text)]
    placements = []
    for link in links:
        span = _resolve_span(text, link) if link.get("start") is not None or link.get("end") is not None else None
        if span is None:
            for candidate in _occurrences(text, link["anchor"]):
                if not any(left < candidate[1] and candidate[0] < right for left, right in taken):
                    span = candidate
                    break
        if span is None or _blocked(text, *span):
            continue
        if any(left < span[1] and span[0] < right for left, right in taken):
            continue
        taken.append(span)
        placements.append((span[0], span[1], link))
    for start, end, link in sorted(placements, reverse=True, key=lambda item: item[0]):
        anchor = text[start:end]
        text = f"{text[:start]}[{anchor}]({_quote_url(link['url'])}){text[end:]}"
    return text
