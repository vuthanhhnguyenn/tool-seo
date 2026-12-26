import base64
import json
from io import BytesIO
from types import SimpleNamespace

import httpx
import mongomock
import pytest
from PIL import Image

from tests.fakes import NoLlm
from writer.errors import ApiError
from writer.images.config import ImageSettings
from writer.images.openrouter import check_key, generate_image
from writer.images.service import ImageService
from writer.store import Store


def _png() -> bytes:
    out = BytesIO()
    Image.new("RGB", (300, 200), "white").save(out, format="PNG")
    return out.getvalue()


PNG = _png()


def _client(respond):
    return httpx.Client(transport=httpx.MockTransport(respond))


def _service(tmp_path, client, providers=(), **settings):
    service = ImageService(
        Store(mongomock.MongoClient().db), SimpleNamespace(ai_providers=lambda: list(providers)), NoLlm(),
        SimpleNamespace(writer_concurrency=1),
        ImageSettings(_env_file=None, **({"text_image_provider": "muse", "image_provider": "muse",
                                          "openrouter_api_key": ""} | settings)), client)
    service.image_dir = tmp_path
    return service


def test_asks_muse_for_one_landscape_picture():
    def respond(request):
        assert str(request.url) == "https://openrouter.ai/api/v1/images"
        assert request.headers["authorization"] == "Bearer k"
        assert json.loads(request.content) == {"model": "meta/muse-image", "prompt": "a box", "n": 1,
                                               "response_format": "b64_json", "aspect_ratio": "3:2"}
        return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(PNG).decode()}]})

    assert generate_image("k", "meta/muse-image", "a box", client=_client(respond)) == (PNG, "image/png")


def test_sends_the_reference_picture():
    def respond(request):
        sent = json.loads(request.content)["input_references"][0]["image_url"]["url"]
        assert sent == "data:image/png;base64," + base64.b64encode(PNG).decode()
        return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(PNG).decode()}]})

    assert generate_image("k", "m", "a box", PNG, "image/png", _client(respond))[0] == PNG


@pytest.mark.parametrize(("status", "words"), [(401, "từ chối khóa"), (402, "hết tiền"), (429, "quá tải"), (400, "bad size")])
def test_says_why_muse_refused(status, words):
    client = _client(lambda request: httpx.Response(status, json={"error": {"message": "bad size"}}))
    with pytest.raises(ApiError, match=words):
        generate_image("k", "m", "a box", client=client)


def test_uses_the_key_of_the_ai_settings_page_and_survives_an_emptied_disk(tmp_path):
    seen = []

    def respond(request):
        seen.append(request.headers["authorization"])
        return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(PNG).decode()}]})

    service = _service(tmp_path, _client(respond), [
        {"baseUrl": "https://api.groq.com/openai/v1", "apiKey": "other"},
        {"baseUrl": "https://openrouter.ai/api/v1", "apiKey": "shared"}])
    image = service.generate_standalone("a box")
    assert seen == ["Bearer shared"] and image["model"] == "meta/muse-image"

    for file in (tmp_path / "standalone").iterdir():
        file.unlink()
    path, mime = service.standalone_file(image["id"])
    assert mime == "image/webp" and path.is_file()
    for file in (tmp_path / "standalone").iterdir():
        file.unlink()
    assert service.edit_standalone(image["id"], "blue background")["id"] != image["id"]


def test_article_picture_comes_back_after_a_deploy(tmp_path, monkeypatch):
    service = _service(tmp_path, None)
    image_id = "a" * 32
    monkeypatch.setattr("writer.images.service.views.require_article",
                        lambda store, article_id: {"images": [{"generatedImageId": image_id}]})
    service._keep(image_id, 7, PNG)
    path, mime = service.file(7, image_id)
    assert mime == "image/webp" and path.is_file()
    service.store.delete_article(7)
    assert service.store.image_file(image_id) is None


def test_status_without_a_key_blocks_the_button(tmp_path):
    status = _service(tmp_path, None).muse_status()
    assert (status["status"], status["required"]) == ("not_configured", True)


@pytest.mark.parametrize(("answer", "status"), [
    (httpx.Response(200, json={"data": {"limit_remaining": None}}), "ready"),
    (httpx.Response(200, json={"data": {"limit_remaining": 0}}), "not_ready"),
    (httpx.Response(401), "unauthorized"),
    (httpx.Response(500), "error"),
])
def test_checks_the_key_without_making_a_picture(answer, status):
    def respond(request):
        if request.url.path == "/api/v1/credits":
            return httpx.Response(403)  # Some keys may not read the balance.
        assert request.url.path == "/api/v1/key"
        return answer

    assert check_key("k", _client(respond))["status"] == status


@pytest.mark.parametrize(("bought", "status"), [(0, "not_ready"), (5, "ready")])
def test_an_account_without_money_is_not_ready(bought, status):
    def respond(request):
        if request.url.path == "/api/v1/credits":
            return httpx.Response(200, json={"data": {"total_credits": bought, "total_usage": 0.02}})
        return httpx.Response(200, json={"data": {"limit_remaining": 1}})

    assert check_key("k", _client(respond))["status"] == status
