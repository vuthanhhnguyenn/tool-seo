"""Backlink tracking with conservative verification until a pinned reader exists."""

from datetime import datetime, timezone
from urllib.parse import urlsplit, urlunsplit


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

    if parsed.scheme.lower() not in ("http", "https") or not hostname or parsed.username or parsed.password:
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


def verify_backlink(source_url: str, published_url: str) -> dict:
    """Record an attempt without probing until a redirect-safe, DNS-pinned reader exists."""
    return {
        "status": "unverified",
        "checkedAt": datetime.now(timezone.utc).isoformat(),
        "anchor": None,
        "rel": None,
    }
