"""Text-to-image through the HH Tech OpenAI-compatible image endpoint."""

import base64

import httpx

from writer.errors import ApiError
from writer.images.muse2api import _image_mime


def generate_image(key: str, base_url: str, model: str, prompt: str,
                   client: httpx.Client | None = None) -> tuple[bytes, str]:
    if not key or not model:
        raise ApiError(409, "HHTECH_NOT_CONFIGURED", "Thiếu HHTECH_IMAGE_API_KEY hoặc HHTECH_IMAGE_MODEL trong images/.env")
    own_client = client is None
    client = client or httpx.Client(timeout=300)
    try:
        response = client.post(
            f"{base_url.rstrip('/')}/images/generations",
            headers={"Authorization": f"Bearer {key}"},
            json={"model": model, "prompt": prompt, "n": 1},
        )
        if response.status_code in (401, 403):
            raise ApiError(502, "HHTECH_ACCESS_DENIED", "HH Tech từ chối key hoặc model ảnh")
        if response.status_code in (402, 429):
            raise ApiError(502, "HHTECH_QUOTA", "HH Tech báo thiếu credit hoặc giới hạn yêu cầu")
        response.raise_for_status()
        item = (response.json().get("data") or [{}])[0]
        if item.get("b64_json"):
            image = base64.b64decode(item["b64_json"], validate=True)
            mime = _image_mime(image)
            if mime:
                return image, mime
        if item.get("url"):
            url = httpx.URL(item["url"])
            if url.scheme != "https":
                raise ApiError(502, "HHTECH_NO_IMAGE", "HH Tech trả URL ảnh không an toàn")
            image_response = client.get(url)
            image_response.raise_for_status()
            image = image_response.content
            mime = _image_mime(image)
            if mime:
                return image, mime
        raise ApiError(502, "HHTECH_NO_IMAGE", "HH Tech không trả ảnh PNG, JPEG hoặc WebP")
    except ApiError:
        raise
    except httpx.HTTPStatusError as error:
        raise ApiError(502, "HHTECH_UPSTREAM_ERROR",
                       f"HH Tech trả HTTP {error.response.status_code} cho model {model}") from error
    except httpx.TimeoutException as error:
        raise ApiError(504, "HHTECH_TIMEOUT", "HH Tech tạo ảnh quá lâu") from error
    except httpx.HTTPError as error:
        raise ApiError(502, "HHTECH_CONNECTION_FAILED", f"Không kết nối được HH Tech khi dùng model {model}") from error
    except (ValueError, IndexError, TypeError) as error:
        raise ApiError(502, "HHTECH_IMAGE_FAILED", f"Không đọc được ảnh từ HH Tech cho model {model}") from error
    finally:
        if own_client:
            client.close()
