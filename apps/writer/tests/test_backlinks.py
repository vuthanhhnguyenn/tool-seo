import socket

import pytest

from fakes import HEADERS


def _article(client):
    response = client.post(
        "/writing/articles",
        json={"focusKeyword": "thùng carton", "groupId": 36},
        headers=HEADERS,
    )
    assert response.status_code == 200
    return response.json()["id"]


def test_backlink_dns_failure_is_saved_as_unverified(client, monkeypatch):
    article_id = _article(client)

    def no_dns(*args, **kwargs):
        raise socket.gaierror("source unavailable")

    monkeypatch.setattr(socket, "getaddrinfo", no_dns)
    response = client.post(
        f"/writing/articles/{article_id}/backlinks",
        json={
            "sourceUrl": "https://industry.example/guide/",
            "publishedUrl": "https://hupuna.com/huong-dan/",
        },
        headers=HEADERS,
    )

    assert response.status_code == 200
    result = response.json()
    assert result["status"] == "unverified"
    assert result["checkedAt"]
    assert result["anchor"] is None
    assert result["rel"] is None
    assert client.get(
        f"/writing/articles/{article_id}/backlinks", headers=HEADERS
    ).json() == [result]


def test_backlink_history_is_scoped_to_article_and_keeps_each_attempt(client, monkeypatch):
    from writer import backlinks

    monkeypatch.setattr(backlinks, "_read_html", lambda url: (url, "<html></html>"))
    first_id = _article(client)
    second_id = _article(client)
    body = {
        "sourceUrl": "https://industry.example/guide/",
        "publishedUrl": "https://hupuna.com/huong-dan/",
    }

    first = client.post(
        f"/writing/articles/{first_id}/backlinks", json=body, headers=HEADERS
    )
    second = client.post(
        f"/writing/articles/{first_id}/backlinks", json=body, headers=HEADERS
    )

    assert first.status_code == second.status_code == 200
    assert client.get(
        f"/writing/articles/{first_id}/backlinks", headers=HEADERS
    ).json() == [second.json(), first.json()]
    assert client.get(
        f"/writing/articles/{second_id}/backlinks", headers=HEADERS
    ).json() == []
    assert client.get(
        "/writing/articles/9999/backlinks", headers=HEADERS
    ).status_code == 404


def test_backlink_urls_must_be_external_source_and_hupuna_destination(client):
    article_id = _article(client)
    headers = HEADERS
    endpoint = f"/writing/articles/{article_id}/backlinks"

    invalid_scheme = client.post(
        endpoint,
        json={
            "sourceUrl": "file:///private/page",
            "publishedUrl": "https://hupuna.com/huong-dan/",
        },
        headers=headers,
    )
    same_site_source = client.post(
        endpoint,
        json={
            "sourceUrl": "https://hupuna.com/old-guide/",
            "publishedUrl": "https://hupuna.com/huong-dan/",
        },
        headers=headers,
    )
    off_site_destination = client.post(
        endpoint,
        json={
            "sourceUrl": "https://industry.example/guide/",
            "publishedUrl": "https://other.example/huong-dan/",
        },
        headers=headers,
    )

    assert invalid_scheme.status_code == 422
    assert same_site_source.status_code == 422
    assert off_site_destination.status_code == 422
    assert client.get(endpoint, headers=headers).json() == []

@pytest.mark.parametrize(("html", "status"), [
    ('<a href="//hupuna.com/huong-dan/#muc" rel="nofollow">Hướng <b>dẫn</b></a>', "found"),
    ('<a href="https://hupuna.com/huong-dan-khac/">Khác</a>', "missing"),
    ('<template><a href="https://hupuna.com/huong-dan/">Ẩn</a></template>', "missing"),
])
def test_backlink_checks_exact_anchor_and_saves_result(client, monkeypatch, html, status):
    from writer import backlinks

    monkeypatch.setattr(backlinks, "_read_html", lambda url: (url, html))
    article_id = _article(client)
    response = client.post(
        f"/writing/articles/{article_id}/backlinks",
        json={
            "sourceUrl": "https://industry.example/guide/",
            "publishedUrl": "https://hupuna.com/huong-dan/",
        },
        headers=HEADERS,
    )
    assert response.status_code == 200
    result = response.json()
    assert result["status"] == status
    assert result["anchor"] == ("Hướng dẫn" if status == "found" else None)
    assert result["rel"] == ("nofollow" if status == "found" else None)
    assert client.get(
        f"/writing/articles/{article_id}/backlinks", headers=HEADERS
    ).json() == [result]


def test_reader_uses_resolved_public_socket_address(monkeypatch):
    from writer.backlinks import _connect_public

    endpoint = ("93.184.216.34", 443)
    monkeypatch.setattr(socket, "getaddrinfo", lambda *args, **kwargs: [
        (socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", endpoint),
    ])

    class Connection:
        def settimeout(self, timeout):
            assert timeout == 4

        def connect(self, address):
            assert address == endpoint

    connection = Connection()
    monkeypatch.setattr(socket, "socket", lambda *args: connection)
    assert _connect_public(("industry.example", 443), 4) is connection


def test_reader_rejects_non_public_dns_answer_before_connecting(monkeypatch):
    from writer.backlinks import _connect_public

    monkeypatch.setattr(socket, "getaddrinfo", lambda *args, **kwargs: [
        (socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", ("93.184.216.34", 443)),
        (socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", ("10.0.0.1", 443)),
    ])
    monkeypatch.setattr(socket, "socket", lambda *args: pytest.fail("must not connect"))
    with pytest.raises(ValueError, match="non-public"):
        _connect_public(("industry.example", 443), 4)


def test_redirect_to_different_host_is_not_fetched(monkeypatch):
    from writer import backlinks

    class Redirect:
        status = 302

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            pass

        def getheader(self, name):
            assert name == "Location"
            return "https://other.example/guide"

    class Connection:
        def __init__(self, host, **kwargs):
            assert host == "industry.example"

        def request(self, method, target, **kwargs):
            assert (method, target) == ("GET", "/guide")

        def getresponse(self):
            return Redirect()

        def close(self):
            pass

    monkeypatch.setattr(backlinks, "HTTPSConnection", Connection)
    assert backlinks.verify_backlink(
        "https://industry.example/guide", "https://hupuna.com/huong-dan/",
    )["status"] == "unverified"
