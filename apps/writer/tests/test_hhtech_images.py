import base64
import json

import httpx
import pytest

from writer.errors import ApiError
from writer.images.hhtech import generate_image


@pytest.mark.parametrize("model", ["gpt-image-2", "grok-imagine-image", "gemini-3.1-flash-image"])
def test_shared_key_and_endpoint_select_image_model(model):
    png = b"\x89PNG\r\n\x1a\nexample"

    def respond(request):
        assert request.url.path == "/v1/images/generations"
        assert request.headers["authorization"] == "Bearer shared-key"
        assert json.loads(request.content) == {"model": model, "prompt": "A box", "n": 1}
        return httpx.Response(200, json={"created": 1, "data": [{"b64_json": base64.b64encode(png).decode()}], "usage": {}})

    with httpx.Client(transport=httpx.MockTransport(respond)) as client:
        assert generate_image("shared-key", "https://hhtechapi.com/v1", model, "A box", client) == (png, "image/png")


def test_missing_key_or_model_does_not_call_provider():
    with pytest.raises(ApiError) as error:
        generate_image("", "https://hhtechapi.com/v1", "gpt-image-2", "A box")
    assert error.value.code == "HHTECH_NOT_CONFIGURED"


def test_image_url_response_downloads_image():
    png = b"\x89PNG\r\n\x1a\nexample"

    def respond(request):
        if request.url.path == "/v1/images/generations":
            return httpx.Response(200, json={"data": [{"url": "https://images.example.com/result.png"}]})
        assert str(request.url) == "https://images.example.com/result.png"
        assert "authorization" not in request.headers
        return httpx.Response(200, content=png)

    with httpx.Client(transport=httpx.MockTransport(respond)) as client:
        assert generate_image("shared-key", "https://hhtechapi.com/v1", "grok-imagine-image", "A box", client) == (png, "image/png")


def test_upstream_http_error_names_status_and_model():
    with httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(503))) as client:
        with pytest.raises(ApiError) as error:
            generate_image("shared-key", "https://hhtechapi.com/v1", "gpt-image-2", "A box", client)
    assert error.value.code == "HHTECH_UPSTREAM_ERROR"
    assert "HTTP 503" in error.value.message
    assert "gpt-image-2" in error.value.message
