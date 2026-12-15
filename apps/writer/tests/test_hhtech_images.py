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
