"""Gắn một link ra trang bên ngoài đáng tin: nguồn đã tra cho bài, rồi tới danh sách cho phép."""

import json
import logging
import re
from typing import Any
from urllib.parse import urlsplit

import httpx

from writer.complete import append_sentence, topic_overlap
from writer.encyclopedia import is_encyclopedia
from writer.links import LinkPick, Target, check_picks, page_name
from writer.models import DraftLink

_TRUSTED = re.compile(r"\.(?:org|int|gov|edu|ac)(?:\.[a-z]{2})?$")


def external_targets(raw: str) -> list[Target]:
    """Outside links the user allowed in EXTERNAL_LINKS; a broken list means none."""
    try:
        items = json.loads(raw or "[]")
        return [
            Target(id=f"ext:{i}", title=t["title"], url=t["url"], kind="external")
            for i, t in enumerate(items)
            if isinstance(t, dict) and isinstance(t.get("title"), str) and t["title"].strip()
            and isinstance(t.get("url"), str) and t["url"].startswith(("http://", "https://")) and not is_encyclopedia(t["url"])
        ] if isinstance(items, list) else []
    except (ValueError, TypeError, KeyError):
        return []


def _host(url: str) -> str:
    parts = urlsplit(url)
    return (parts.hostname or "").lower() if parts.scheme == "https" else ""


def is_allowed(url: str, allowed: set[str], article: dict) -> bool:
    """Trang ngoài được phép xuất hiện trong bài: danh sách cho phép và nguồn đã tra của chính bài đó; không bao giờ là Wikipedia."""
    if is_encyclopedia(url):
        return False
    if url in allowed:
        return True
    return bool(_TRUSTED.search(_host(url))) and any(s.get("url") == url for s in (article.get("research") or {}).get("sources") or [])


def _get(url: str, params: dict[str, Any] | None = None) -> httpx.Response | None:
    try:
        response = httpx.get(url, params=params, timeout=8, headers={"User-Agent": "seo-tool/1.0 (link checker) python-httpx"})
        if response.status_code == 200:
            return response
        logging.getLogger(__name__).warning("Trang ngoài %s trả %s", _host(url), response.status_code)
    except httpx.HTTPError as error:
        logging.getLogger(__name__).warning("Không mở được trang ngoài %s: %s", _host(url), type(error).__name__)
    return None


def _sources(article: dict) -> list[tuple[Target, str]]:
    """Nguồn đã tra còn mở được, kèm dữ kiện nó chứng minh."""
    research = article.get("research") or {}
    titles = {s.get("url"): s.get("title") or "" for s in research.get("sources") or []}
    found = []
    for fact in research.get("facts") or []:
        url = fact.get("sourceUrl") or ""
        if titles.get(url) and _TRUSTED.search(_host(url)) and not is_encyclopedia(url) and all(target.url != url for target, _ in found):
            found.append((Target(id=f"src:{url}", title=titles[url], url=url, kind="external"), fact.get("text") or ""))
    return found


def _place(content: dict, target: Target, about: str, least: int) -> dict | None:
    """Gắn vào chữ có sẵn trong mục hợp nhất; không có chữ hợp thì thêm một câu ghi nguồn."""
    sections = content["draft"]["sections"]
    links = content.get("links") or []
    existing = [DraftLink.model_validate(link) for link in links]
    name = page_name(target.title)
    order = sorted(range(len(sections)), key=lambda i: -topic_overlap(f"{sections[i]['heading']} {sections[i]['text']}", about))
    focus = content["draft"].get("focusKeyword", "").lower()

    def put(index: int, text: str, anchor: str) -> dict | None:
        pick = LinkPick(section_index=index, anchor=anchor, target_id=target.id, reason="")
        named = target.model_copy(update={"title": anchor})
        if not check_picks([pick], {index: text}, [named], existing):
            return None
        changed = [{**s, "text": text} if i == index else s for i, s in enumerate(sections)]
        link = {"sectionIndex": index, "anchor": anchor, "url": target.url, "kind": "external"}
        return {**content, "draft": {**content["draft"], "sections": changed}, "links": [*links, link]}

    near = [i for i in order if topic_overlap(f"{sections[i]['heading']} {sections[i]['text']}", about) >= least]
    if name.lower() != focus:
        for index in near:
            match = re.search(rf"(?<!\w){re.escape(name)}(?!\w)", sections[index]["text"], re.IGNORECASE)
            if match and (done := put(index, sections[index]["text"], match.group())):
                return done
    for index in near:
        text = append_sentence(sections[index]["text"], f"Tài liệu tham khảo: {name}.")
        if text and (done := put(index, text, name)):
            return done
    return None


def add_outside_link(content: dict, article: dict, allowed: list[Target]) -> dict | None:
    """Bài có thêm một link ngoài dofollow, hoặc None khi đã có hoặc không có trang nào thật sự hợp."""
    if any(link["kind"] == "external" for link in content.get("links") or []):
        return None
    try:
        for target, fact in _sources(article):
            if _get(target.url) and (done := _place(content, target, fact, 2)):
                return done
        terms = [article["focus_keyword"], *(article.get("secondary") or [])[:5]]
        topic = " ".join(terms)
        for target in sorted(allowed, key=lambda t: -topic_overlap(topic, t.title)):
            if topic_overlap(topic, target.title) >= 2 and (done := _place(content, target, target.title, 2)):
                return done
        return None
    except Exception:
        logging.getLogger(__name__).warning("Không gắn được link ngoài", exc_info=True)
        return None
