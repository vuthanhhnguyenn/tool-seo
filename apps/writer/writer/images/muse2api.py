"""Image generation through a local muse2api gateway."""

import base64

import httpx

from writer.errors import ApiError


def generate_image(key: str, base_url: str, prompt: str, reference: bytes | None = None,
                   mime: str = "image/png", client: httpx.Client | None = None) -> tuple[bytes, str]:
    if not key:
        raise ApiError(409, "MUSE2API_NOT_CONFIGURED", "Thiếu MUSE2API_API_KEY trong images/.env")
    own_client = client is None
    client = client or httpx.Client(timeout=300)
    headers = {"Authorization": f"Bearer {key}"}
    url = base_url.rstrip("/")
    try:
        if reference is None:
            response = client.post(f"{url}/images/generations", headers=headers,
                                   json={"prompt": prompt, "response_format": "b64_json"})
        else:
            extension = {"image/jpeg": "jpg", "image/webp": "webp"}.get(mime, "png")
            response = client.post(
                f"{url}/images/edits", headers=headers,
                data={"prompt": prompt, "response_format": "b64_json"},
                files={"image[]": (f"reference.{extension}", reference, mime)},
            )
        response.raise_for_status()
        item = (response.json().get("data") or [{}])[0]
        if item.get("b64_json"):
            image = base64.b64decode(item["b64_json"], validate=True)
            result_mime = _image_mime(image)
            if result_mime:
                return image, result_mime
        if item.get("url"):
            image_response = client.get(item["url"], headers=headers)
            image_response.raise_for_status()
            image = image_response.content
            result_mime = _image_mime(image)
            if result_mime:
                return image, result_mime
        raise ApiError(502, "MUSE2API_NO_IMAGE", "muse2api không trả về ảnh PNG, JPEG hoặc WebP")
    except httpx.HTTPStatusError as error:
        raise ApiError(502, "MUSE2API_UPSTREAM_ERROR",
                       f"muse2api tr\u1ea3 HTTP {error.response.status_code}") from error
    except httpx.TimeoutException as error:
        raise ApiError(504, "MUSE2API_TIMEOUT", "muse2api t\u1ea1o \u1ea3nh qu\u00e1 l\u00e2u") from error
    except httpx.HTTPError as error:
        raise ApiError(502, "MUSE2API_CONNECTION_FAILED",
                       "Kh\u00f4ng k\u1ebft n\u1ed1i ho\u1eb7c t\u1ea3i \u0111\u01b0\u1ee3c \u1ea3nh t\u1eeb muse2api") from error
    except (ValueError, IndexError, TypeError) as error:
        raise ApiError(502, "MUSE2API_RESPONSE_INVALID",
                       "Ph\u1ea3n h\u1ed3i muse2api kh\u00f4ng ch\u1ee9a \u1ea3nh h\u1ee3p l\u1ec7") from error
    finally:
        if own_client:
            client.close()


def _image_mime(image: bytes) -> str:
    if image.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if image.startswith(b"\xff\xd8"):
        return "image/jpeg"
    if len(image) >= 12 and image[:4] == b"RIFF" and image[8:12] == b"WEBP":
        return "image/webp"
    return ""
