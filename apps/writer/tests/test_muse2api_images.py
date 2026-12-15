import base64

import httpx

from writer.images.muse2api import generate_image


def test_text_image_reads_base64_png():
    png = b"\x89PNG\r\n\x1a\nexample"

    def respond(request):
        assert request.url.path == "/v1/images/generations"
        assert request.headers["authorization"] == "Bearer test-key"
        assert b'"prompt":"a box"' in request.content
        return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(png).decode()}]})

    with httpx.Client(transport=httpx.MockTransport(respond)) as client:
        assert generate_image("test-key", "http://localhost:18610/v1", "a box", client=client) == (png, "image/png")


def test_reference_image_uses_edit_endpoint_and_fetches_result():
    jpeg = b"\xff\xd8example"

    def respond(request):
        if request.url.path == "/v1/images/edits":
            assert request.headers["authorization"] == "Bearer test-key"
            assert b"reference.jpg" in request.content
            assert jpeg in request.content
            return httpx.Response(200, json={"data": [{"url": "http://localhost:18610/v1/media/result.jpg"}]})
        assert request.url.path == "/v1/media/result.jpg"
        return httpx.Response(200, content=jpeg, headers={"content-type": "image/jpeg"})

    with httpx.Client(transport=httpx.MockTransport(respond)) as client:
        assert generate_image("test-key", "http://localhost:18610/v1", "a box", jpeg, "image/jpeg", client) == (jpeg, "image/jpeg")


def test_text_image_accepts_gateway_webp():
    webp = b"RIFF\x04\x00\x00\x00WEBP"

    def respond(request):
        return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(webp).decode()}]})

    with httpx.Client(transport=httpx.MockTransport(respond)) as client:
        assert generate_image("test-key", "http://localhost:18610/v1", "a box", client=client) == (webp, "image/webp")
