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


def test_backlink_attempt_is_saved_as_unverified_without_network(client, monkeypatch):
    article_id = _article(client)

    def no_dns(*args, **kwargs):
        pytest.fail("backlink tracking must not resolve or probe URLs")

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


def test_backlink_history_is_scoped_to_article_and_keeps_each_attempt(client):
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
