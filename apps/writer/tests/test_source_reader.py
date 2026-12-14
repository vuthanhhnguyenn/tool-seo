import httpx
import pytest

from writer import source_reader
from writer.config import Settings
from writer.source_reader import SourceReadError, SourceReader

PAGE = """<html><head><title>Hộp carton - cách chọn đúng loại | Hupuna</title>
<meta name="description" content="Cách chọn hộp carton"></head>
<body><nav>Menu Trang chủ</nav><article><h1>Hộp carton</h1><h2>Hộp 3 lớp là gì?</h2><p>Hộp ba lớp dùng cho hàng nhẹ.</p>
<h3>Khi nào chọn 5 lớp?</h3><p>Hàng nặng cần năm lớp.</p></article><footer>Liên hệ</footer></body></html>"""


def reader(monkeypatch, handler, hosts=""):
    monkeypatch.setattr(source_reader, "_unsafe_host", lambda host: host.startswith("10.") or host == "localhost")
    transport = httpx.MockTransport(handler)
    real = httpx.Client
    monkeypatch.setattr(source_reader.httpx, "Client", lambda **kw: real(transport=transport, **kw))
    return SourceReader(Settings(_env_file=None, api_key="k" * 32, rewrite_allowed_hosts=hosts))


def html(body=PAGE, status=200, ctype="text/html; charset=utf-8", headers=None):
    return httpx.Response(status, content=body.encode("utf-8"), headers={"content-type": ctype, **(headers or {})})


def test_reads_title_headings_text_and_a_short_keyword(monkeypatch):
    out = reader(monkeypatch, lambda r: html()).read("https://hupuna.com/cach-chon-hop-carton/")
    snap = out["snapshot"]
    assert snap["title"] == "Hộp carton - cách chọn đúng loại | Hupuna"
    assert snap["slug"] == "cach-chon-hop-carton"
    assert snap["metaDescription"] == "Cách chọn hộp carton"
    assert snap["headings"] == [{"level": 2, "text": "Hộp 3 lớp là gì?"}, {"level": 3, "text": "Khi nào chọn 5 lớp?"}]
    assert "Hộp ba lớp" in out["text"] and "Menu" not in out["text"] and "Liên hệ" not in out["text"]
    assert out["suggestedKeyword"] == "hộp carton"


def test_refuses_other_hosts_schemes_and_internal_addresses(monkeypatch):
    r = reader(monkeypatch, lambda req: html())
    for url in ("https://example.com/a", "ftp://hupuna.com/a", "https://10.0.0.5/a", "http://localhost/a", "not a url"):
        with pytest.raises(SourceReadError):
            r.read(url)


def test_a_redirect_to_another_host_is_refused(monkeypatch):
    r = reader(monkeypatch, lambda req: httpx.Response(302, headers={"location": "https://evil.example/x"}))
    with pytest.raises(SourceReadError):
        r.read("https://hupuna.com/a")


def test_too_many_redirects(monkeypatch):
    r = reader(monkeypatch, lambda req: httpx.Response(302, headers={"location": "https://hupuna.com/loop"}))
    with pytest.raises(SourceReadError):
        r.read("https://hupuna.com/a")


def test_non_html_empty_and_failed_pages(monkeypatch):
    with pytest.raises(SourceReadError):
        reader(monkeypatch, lambda req: html("{}", ctype="application/json")).read("https://hupuna.com/a")
    with pytest.raises(SourceReadError):
        reader(monkeypatch, lambda req: html("<html><body></body></html>")).read("https://hupuna.com/a")
    with pytest.raises(SourceReadError):
        reader(monkeypatch, lambda req: html(status=404)).read("https://hupuna.com/a")


def test_oversized_page_is_refused(monkeypatch):
    big = "<html><body><article><p>" + "a " * (source_reader.MAX_BYTES // 2 + 10) + "</p></article></body></html>"
    with pytest.raises(SourceReadError):
        reader(monkeypatch, lambda req: html(big)).read("https://hupuna.com/a")


def test_configured_hosts_replace_the_default(monkeypatch):
    r = reader(monkeypatch, lambda req: html(), hosts="blog.hupuna.com")
    assert r.read("https://blog.hupuna.com/a")["snapshot"]["title"]
    with pytest.raises(SourceReadError):
        r.read("https://hupuna.com/a")
