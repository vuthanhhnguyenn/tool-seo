"""Safe, small HTML reader for Hupuna rewrite sources."""
import ipaddress
import socket
from datetime import datetime, timezone
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse
import httpx

MAX_BYTES = 2 * 1024 * 1024
MAX_TEXT = 12000

class SourceReadError(Exception):
    pass

def _unsafe_host(host: str) -> bool:
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError:
        return True
    for info in infos:
        addr = ipaddress.ip_address(info[4][0])
        if addr.is_loopback or addr.is_private or addr.is_link_local or addr.is_multicast or addr.is_reserved:
            return True
    return False

class _Parser(HTMLParser):
    def __init__(self):
        super().__init__(); self.title = ""; self.meta = ""; self.headings = []; self.parts = []; self.stack = []; self.skip = 0; self.in_main = False; self.main_score = 0
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs); self.stack.append(tag)
        if tag in ("script", "style", "nav", "footer", "menu") : self.skip += 1
        if tag in ("article", "main"): self.in_main = True
        if tag == "title": self._capture = "title"
        if tag == "meta" and attrs.get("name", "").lower() == "description": self.meta = attrs.get("content", "")
        if tag in ("h2", "h3") and self.in_main: self._heading = (int(tag[1]), [])
    def handle_endtag(self, tag):
        if tag in ("script", "style", "nav", "footer", "menu") and self.skip: self.skip -= 1
        if tag == "title":
            self._capture = None
        if hasattr(self, "_heading") and tag == "h" + str(self._heading[0]):
            text = " ".join("".join(self._heading[1]).split());
            if text: self.headings.append({"level": self._heading[0], "text": text})
            del self._heading
        if self.stack: self.stack.pop()
    def handle_data(self, data):
        if self.skip: return
        if getattr(self, "_capture", None) == "title": self.title += data
        if hasattr(self, "_heading"): self._heading[1].append(data)
        if self.in_main or any(x in self.stack for x in ("article", "main", "p", "li")): self.parts.append(data)

class SourceReader:
    def __init__(self, settings):
        self.settings = settings
        configured = [x.strip().lower() for x in settings.rewrite_allowed_hosts.split(",") if x.strip()]
        if not configured:
            configured = ["hupuna.com", "www.hupuna.com"]
        self.allowed = set(configured)
    def _check(self, url):
        p = urlparse(url)
        if p.scheme not in ("http", "https") or not p.hostname or p.hostname.lower() not in self.allowed or _unsafe_host(p.hostname): raise SourceReadError("Link không hợp lệ hoặc máy chủ không được phép")
        return p
    def read(self, url):
        current = url
        try:
            with httpx.Client(timeout=15, follow_redirects=False) as client:
                for _ in range(4):
                    self._check(current); response = client.get(current)
                    if response.status_code in (301,302,303,307,308):
                        location = response.headers.get("location");
                        if not location: raise SourceReadError("Không tải được trang")
                        current = urljoin(current, location); continue
                    response.raise_for_status()
                    if "text/html" not in response.headers.get("content-type", "").lower(): raise SourceReadError("Trang không phải HTML")
                    if len(response.content) > MAX_BYTES: raise SourceReadError("Trang quá lớn")
                    parser = _Parser(); parser.feed(response.content.decode(response.encoding or "utf-8", errors="replace")); text = " ".join(" ".join(parser.parts).split())[:MAX_TEXT]
                    if not text: raise SourceReadError("Không đọc được nội dung trang")
                    slug = urlparse(current).path.strip("/").split("/")[-1] or ""
                    title = " ".join(parser.title.split()); words = len(text.split())
                    snapshot = {"title": title, "metaDescription": " ".join(parser.meta.split()), "slug": slug, "wordCount": words, "headings": parser.headings, "fetchedAt": datetime.now(timezone.utc).isoformat()}
                    base = title.split("|")[0].split(" – ")[0].split(" - ")[0]; keyword = " ".join(base.lower().split()[:6])
                    return {"snapshot": snapshot, "text": text, "suggestedKeyword": keyword}
        except SourceReadError: raise
        except Exception as e: raise SourceReadError("Không tải được trang: " + str(e)) from e
        raise SourceReadError("Chuyển hướng quá nhiều")

def read(url, settings):
    return SourceReader(settings).read(url)
