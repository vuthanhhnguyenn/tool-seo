"""Verify public HTML backlinks and record the result independently of approval."""

import ipaddress
import socket
from datetime import datetime, timezone
from html.parser import HTMLParser
from http.client import HTTPConnection, HTTPException, HTTPSConnection
from time import monotonic
from urllib.parse import quote, urljoin, urlsplit, urlunsplit

from writer.source_reader import MAX_BYTES

_REDIRECTS = {301, 302, 303, 307, 308}


def normalize_url(value: str) -> str:
    value = value.strip()
    if not value or len(value) > 2048 or any(char.isspace() or ord(char) < 32 for char in value) or "\\" in value:
        raise ValueError("URL không hợp lệ")

    try:
        parsed = urlsplit(value)
        hostname = parsed.hostname
        port = parsed.port
    except ValueError:
        raise ValueError("URL không hợp lệ") from None

    if (parsed.scheme.lower() not in ("http", "https") or not hostname
            or parsed.username is not None or parsed.password is not None or port == 0):
        raise ValueError("URL phải dùng HTTP hoặc HTTPS và không chứa thông tin đăng nhập")

    try:
        host = hostname.rstrip(".").encode("idna").decode("ascii").lower()
    except UnicodeError:
        raise ValueError("Tên miền không hợp lệ") from None
    if not host:
        raise ValueError("Tên miền không hợp lệ")

    is_ipv6 = ":" in host
    netloc = f"[{host}]" if is_ipv6 else host
    if port and port != (80 if parsed.scheme.lower() == "http" else 443):
        netloc += f":{port}"

    return urlunsplit((parsed.scheme.lower(), netloc, parsed.path or "/", parsed.query, ""))


def _site_hosts(site_url: str, configured_hosts: str) -> set[str]:
    hosts = set()
    candidates = [site_url, *(host.strip() for host in configured_hosts.split(","))]
    for candidate in candidates:
        if not candidate:
            continue
        try:
            parsed = urlsplit(candidate if "://" in candidate else f"//{candidate}")
            host = (parsed.hostname or "").rstrip(".").encode("idna").decode("ascii").lower()
        except (UnicodeError, ValueError):
            continue
        if host:
            hosts.add(host)
            hosts.add(host[4:] if host.startswith("www.") else f"www.{host}")
    return hosts


def validate_backlink_urls(source_url: str, published_url: str, settings) -> tuple[str, str]:
    source = normalize_url(source_url)
    published = normalize_url(published_url)
    source_host = urlsplit(source).hostname or ""
    published_host = urlsplit(published).hostname or ""
    site_hosts = _site_hosts(settings.site_url, settings.rewrite_allowed_hosts)

    if published_host not in site_hosts:
        raise ValueError("URL bài đã đăng phải thuộc website Hupuna đã cấu hình")
    site_roots = {host[4:] if host.startswith("www.") else host for host in site_hosts}
    if any(source_host == host or source_host.endswith(f".{host}") for host in site_roots):
        raise ValueError("URL nguồn phải thuộc một website bên ngoài Hupuna")
    return source, published


def _connect_public(address, timeout, source_address=None):
    host, port = address
    endpoints = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM, proto=socket.IPPROTO_TCP)
    if not endpoints:
        raise ValueError("Source did not resolve")
    for _, _, _, _, endpoint in endpoints:
        ip = ipaddress.ip_address(endpoint[0])
        if not ip.is_global or ip.is_multicast or ip.is_reserved or getattr(ip, "is_site_local", False):
            raise ValueError("Source has a non-public address")
    family, kind, protocol, _, endpoint = endpoints[0]
    connection = socket.socket(family, kind, protocol)
    try:
        connection.settimeout(timeout)
        connection.connect(endpoint)
    except OSError:
        connection.close()
        raise
    return connection


def _read_html(source_url: str) -> tuple[str, str]:
    current = normalize_url(source_url)
    origin_host = urlsplit(current).hostname
    deadline = monotonic() + 10
    for _ in range(4):
        parsed = urlsplit(current)
        secure = parsed.scheme == "https"
        port = 443 if secure else 80
        if parsed.hostname != origin_host or parsed.port not in (None, port):
            raise ValueError("Source host or port is not allowed")
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise TimeoutError("Source timed out")
        connect = HTTPSConnection if secure else HTTPConnection
        connection = connect(parsed.hostname, port=port, timeout=min(remaining, 4))
        # Connect to the checked socket address while retaining the host for HTTP and TLS.
        connection._create_connection = _connect_public
        target = quote(urlunsplit(("", "", parsed.path, parsed.query, "")), safe="/%?=&;:+,@!$'()*[]~-")
        try:
            connection.request("GET", target, headers={"Accept": "text/html"})
            with connection.getresponse() as response:
                if response.status in _REDIRECTS:
                    location = response.getheader("Location")
                    if not location:
                        raise ValueError("Redirect without location")
                    next_url = normalize_url(urljoin(current, location))
                    if secure and urlsplit(next_url).scheme != "https":
                        raise ValueError("Insecure redirect")
                    current = next_url
                    continue
                if response.status != 200 or response.headers.get_content_type() != "text/html":
                    raise ValueError("Source did not return a complete HTML page")
                if response.getheader("Content-Encoding", "identity").lower() != "identity":
                    raise ValueError("Unexpected content encoding")
                body = bytearray()
                while len(body) <= MAX_BYTES and monotonic() < deadline:
                    chunk = response.read1(min(64 * 1024, MAX_BYTES + 1 - len(body)))
                    if not chunk:
                        if response.length not in (None, 0):
                            raise ValueError("Incomplete response body")
                        return current, body.decode(response.headers.get_content_charset() or "utf-8", errors="replace")
                    body.extend(chunk)
                raise ValueError("Source was too large or timed out")
        finally:
            connection.close()
    raise ValueError("Too many redirects")


class _Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.base = None
        self.links = []
        self.active = None
        self.template_depth = 0

    def handle_starttag(self, tag, attrs):
        if tag == "template":
            self.template_depth += 1
        if self.template_depth:
            return
        attrs = dict(attrs)
        if tag == "base" and self.base is None and attrs.get("href") is not None:
            self.base = attrs["href"]
        if tag == "a":
            self.active = None
            if attrs.get("href"):
                text = []
                self.links.append((attrs["href"], attrs.get("rel"), text))
                self.active = text

    def handle_endtag(self, tag):
        if tag == "template" and self.template_depth:
            self.template_depth -= 1
        elif tag == "a" and not self.template_depth:
            self.active = None

    def handle_data(self, data):
        if self.active is not None and not self.template_depth:
            self.active.append(data)


def verify_backlink(source_url: str, published_url: str) -> dict:
    result = {
        "status": "unverified",
        "checkedAt": datetime.now(timezone.utc).isoformat(),
        "anchor": None,
        "rel": None,
    }
    try:
        final_url, html = _read_html(source_url)
        parser = _Links()
        parser.feed(html)
        parser.close()
        base = urljoin(final_url, parser.base or "")
        for href, rel, text in parser.links:
            try:
                target = normalize_url(urljoin(base, href))
            except ValueError:
                continue
            if target == published_url:
                return result | {
                    "status": "found",
                    "anchor": " ".join("".join(text).split())[:500] or None,
                    "rel": " ".join((rel or "").split())[:200] or None,
                }
    except (OSError, HTTPException, LookupError, ValueError):
        return result
    return result | {"status": "missing"}
