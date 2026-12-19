import json

import httpx
import pytest

from writer.be_client import BeClient, BeError


def client(handler):
    return BeClient("http://be", "k" * 32, httpx.Client(transport=httpx.MockTransport(handler)))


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


def test_sends_a_jwt_the_api_can_verify_when_a_secret_is_set():
    from writer.be_client import sign_jwt

    seen = {}

    def handler(request):
        seen["auth"] = request.headers.get("authorization")
        return httpx.Response(200, json={})

    be = BeClient("http://be", "k" * 32, httpx.Client(transport=httpx.MockTransport(handler)), auth_secret="s" * 32)
    be.company()
    assert seen["auth"].startswith("Bearer ")
    # Fixed clock: the token is deterministic for a given secret.
    assert sign_jwt("s" * 32, 0) == sign_jwt("s" * 32, 0)
    assert sign_jwt("s" * 32, 0).count(".") == 2


def test_be_error_carries_the_status_code():
    with pytest.raises(BeError) as raised:
        client(lambda r: httpx.Response(418, text="x")).company()
    assert raised.value.status == 418
    with pytest.raises(BeError) as down:
        def refused(request):
            raise httpx.ConnectError("refused")

        client(refused).company()
    assert down.value.status is None


def test_competitor_handoff_is_none_on_404_and_409_but_raises_otherwise():
    def handler(request):
        table = {"/competitors/runs/1/handoff": 200, "/competitors/runs/2/handoff": 409,
                 "/competitors/runs/3/handoff": 404, "/competitors/runs/4/handoff": 500}
        status = table[request.url.path]
        return httpx.Response(status, json={"focusKeyword": "ok"} if status == 200 else {})

    be = client(handler)
    assert be.competitor_handoff(1) == {"focusKeyword": "ok"}
    assert be.competitor_handoff(2) is None  # lượt chưa có so sánh hoặc insight
    assert be.competitor_handoff(3) is None  # lượt bị xóa
    with pytest.raises(BeError):
        be.competitor_handoff(4)  # lỗi khác vẫn nổi lên để brief ghi dòng trạng thái


def test_competitor_report_is_none_when_the_run_cannot_be_read():
    def handler(request):
        if request.url.path == "/competitors/runs/1/report":
            return httpx.Response(200, json={"pages": []})
        return httpx.Response(404, json={})

    be = client(handler)
    assert be.competitor_report(1) == {"pages": []}
    assert be.competitor_report(9) is None


def test_competitor_semantic_pack_needs_items():
    def handler(request):
        table = {
            "/competitors/runs/1/semantic-keywords": httpx.Response(200, json={"runId": 1, "items": [], "model": None}),
            "/competitors/runs/2/semantic-keywords": httpx.Response(200, json=None),
            "/competitors/runs/3/semantic-keywords": httpx.Response(200, text=""),
            "/competitors/runs/4/semantic-keywords": httpx.Response(500, text="x"),
        }
        return table[request.url.path]

    be = client(handler)
    assert be.competitor_semantic(1) == {"runId": 1, "items": [], "model": None}
    assert be.competitor_semantic(2) is None  # null
    assert be.competitor_semantic(3) is None  # thân rỗng
    assert be.competitor_semantic(4) is None  # lỗi


def test_suggest_passes_queries_through_and_fails_quietly():
    def handler(request):
        assert request.method == "POST" and request.url.path == "/search/suggest"
        body = json.loads(request.content)
        if body["queries"] == ["boom"]:
            return httpx.Response(500, text="x")
        return httpx.Response(200, json={"suggestions": ["giá thùng carton", "cách dán băng keo"]})

    be = client(handler)
    assert be.suggest(["thùng carton", "giá thùng carton"]) == ["giá thùng carton", "cách dán băng keo"]
    assert be.suggest(["boom"]) == []  # gợi ý lỗi thì nhóm long-tail chỉ còn PAA và đối thủ
    assert client(lambda r: httpx.Response(200, json={})).suggest(["x"]) == []


def test_site_outlines_passes_the_query():
    def handler(request):
        assert request.method == "GET"
        assert request.url.path == "/catalog/outlines"
        assert request.url.params["q"] == "màng PE"
        return httpx.Response(200, json=[{"title": "Cách quấn màng PE"}])

    assert client(handler).site_outlines("màng PE") == [{"title": "Cách quấn màng PE"}]


def test_site_outlines_returns_empty_for_old_api_or_non_list():
    assert client(lambda r: httpx.Response(404)).site_outlines("màng PE") == []
    assert client(lambda r: httpx.Response(200, json={})).site_outlines("màng PE") == []


def test_link_targets_sends_one_q_per_term_and_skips_blank_ones():
    seen = {}

    def handler(request):
        seen["q"] = request.url.params.get_list("q")
        return httpx.Response(200, json=[{"id": "post:0", "title": "t", "url": "u", "kind": "post"}])

    got = client(handler).link_targets(["hộp carton", " ", "băng keo"])
    assert seen["q"] == ["hộp carton", "băng keo"] and got[0]["id"] == "post:0"


def test_products_are_fetched_and_cached():
    calls = []
    def handler(request):
        calls.append(request.url.path)
        return httpx.Response(200, json=[{"name": "Khay xốp"}])
    be = client(handler)
    assert be.products() == be.products()
    assert calls == ["/catalog/products"]
