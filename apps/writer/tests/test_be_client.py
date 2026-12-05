import httpx
import pytest

from writer.be_client import BeClient, BeError


def client(handler):
    return BeClient("http://be", "k" * 32, httpx.Client(transport=httpx.MockTransport(handler)))


def test_sends_the_key_and_reads_products():
    seen = {}

    def handler(request):
        seen.update(url=str(request.url), key=request.headers["x-api-key"])
        return httpx.Response(200, json=[{"id": 1}])

    assert client(handler).products(36) == [{"id": 1}]
    assert seen == {"url": "http://be/catalog/products?groupId=36", "key": "k" * 32}


def test_posts_rule_checks():
    def handler(request):
        return httpx.Response(201, json={"passed": True, "path": request.url.path})

    assert client(handler).check_outline({})["path"] == "/rules/check-outline"
    assert client(handler).check_article({})["path"] == "/rules/check"


def test_errors_become_be_error():
    with pytest.raises(BeError):
        client(lambda r: httpx.Response(500, text="x")).company()

    def down(request):
        raise httpx.ConnectError("refused")

    with pytest.raises(BeError):
        client(down).company()
