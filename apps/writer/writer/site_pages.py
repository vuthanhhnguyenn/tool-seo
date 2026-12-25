"""Đọc nội dung thật của trang Hupuna mà bài sẽ link tới, để câu có link nói đúng những gì trang đó viết."""

import re
import time
from html.parser import HTMLParser
from urllib.parse import urlsplit

from writer import outside
from writer.be_client import BeError

MAX_NOTES = 1000
_KEEP = 3600.0
_KEEP_MISSING = 300.0  # Website lỗi thoáng qua thì thử lại sớm.
_BLOCKS = {"p", "div", "li", "tr", "br", "h1", "h2", "h3", "h4", "table", "ul", "ol", "figure"}
_CAPTION = re.compile(r"\[caption[^\]]*\].*?\[/caption\]", re.DOTALL)
# Giá trên trang đổi luôn, nên không đưa cho AI chép vào bài.
_PRICE = re.compile(r"\d[\d.,]*\s*(?:đ|₫|vnđ|vnd|đồng|nghìn|triệu)(?!\w)", re.IGNORECASE)


class _Text(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.rows, self.headings = [""], []
        self.skip = 0
        self.heading = False

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "figcaption"):
            self.skip += 1
        elif tag in _BLOCKS:
            self.rows.append("")
        elif tag in ("td", "th") and self.rows[-1].strip():
            self.rows[-1] += " | "
        if tag == "h2":
            self.heading = True
            self.headings.append("")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "figcaption"):
            self.skip = max(0, self.skip - 1)
        elif tag in _BLOCKS:
            self.rows.append("")
        if tag == "h2":
            self.heading = False

    def handle_data(self, data):
        if self.skip:
            return
        if self.heading:
            self.headings[-1] += data
        else:
            self.rows[-1] += re.sub(r"\s+", " ", data)


def _cut(text: str, limit: int, stop: str = ". ") -> str:
    """Cắt ở chỗ hết câu, không cắt giữa chữ."""
    if len(text) <= limit:
        return text
    at = text.rfind(stop, 0, limit)
    return text[:at + 1].rstrip("; ") if at > 0 else text[:limit].rsplit(" ", 1)[0]


def notes_of(text: str, headings: list[str] = ()) -> str:
    """Phần đáng đọc của một trang: đoạn mở đầu, tên các phần, rồi các dòng quy cách có số."""
    rows = [" ".join(row.split()) for row in _CAPTION.sub("", text).splitlines()]
    rows = [row for row in rows if ("|" in row and not row.endswith("|")) or (len(row) >= 60 and not row.endswith((":", "?")))]
    rows = [row for row in rows if not _PRICE.search(row)]
    opening = next((row for row in rows if "|" not in row), "")
    names = "; ".join(name for heading in headings if (name := " ".join(heading.split())))
    picked = [row for row in (_cut(opening, 400), f"Trang có các phần: {_cut(names, 300, "; ")}" if names else "") if row]
    size = sum(map(len, picked))
    for row in sorted((r for r in rows if r != opening and re.search(r"\d", r)), key=lambda r: "|" not in r):
        if len(row) <= 300 and size + len(row) <= MAX_NOTES:
            picked.append(row)
            size += len(row)
    return "\n".join(picked)


class SitePages:
    def __init__(self, be, site_url: str):
        self.be = be
        self.host = (urlsplit(site_url).hostname or "").removeprefix("www.")
        self._known: dict[str, tuple[float, str]] = {}

    def notes(self, target: dict) -> str:
        """Ghi chép từ trang đích; không đọc được trang thì dùng phần tóm tắt có sẵn."""
        url = target["url"]
        known = self._known.get(url)
        if known and time.monotonic() < known[0]:
            return known[1]
        read = self._product(url) if target.get("kind") == "product" else self._post(url, target.get("kind"))
        if len(self._known) >= 300:
            self._known.clear()
        notes = read or (target.get("summary") or "")[:400]
        self._known[url] = (time.monotonic() + (_KEEP if read else _KEEP_MISSING), notes)
        return notes

    def _product(self, url: str) -> str:
        try:
            products = self.be.products()
        except BeError:
            return ""
        found = next((p for p in products if str(p.get("url") or "").rstrip("/") == url.rstrip("/")), None)
        return notes_of(str(found.get("description") or "")) if found else ""

    def _post(self, url: str, kind: str | None) -> str:
        parts = urlsplit(url)
        slug = parts.path.strip("/").split("/")[-1]
        if not slug or not self.host or (parts.hostname or "").removeprefix("www.") != self.host:
            return ""
        response = outside._get(f"{parts.scheme}://{parts.netloc}/wp-json/wp/v2/{'pages' if kind == 'page' else 'posts'}",
                                {"slug": slug, "_fields": "content"})
        try:
            html = response.json()[0]["content"]["rendered"] if response else ""
        except (ValueError, LookupError, TypeError):
            return ""
        parser = _Text()
        parser.feed(html)
        return notes_of("\n".join(parser.rows), parser.headings)
