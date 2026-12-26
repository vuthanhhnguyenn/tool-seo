"""Muse Image (Meta) through OpenRouter's image endpoint: needs a key only, no gateway to keep running."""

import base64

import httpx

from writer.errors import ApiError
from writer.images.muse2api import _image_mime

BASE_URL = "https://openrouter.ai/api/v1"


def is_openrouter(url: str) -> bool:
    return httpx.URL(url).host == "openrouter.ai"


def generate_image(key: str, model: str, prompt: str, reference: bytes | None = None,
                   mime: str = "image/png", client: httpx.Client | None = None) -> tuple[bytes, str]:
    if not key:
        raise ApiError(409, "MUSE_NOT_CONFIGURED", "Chưa có khóa OpenRouter để tạo ảnh bằng Muse. Thêm khóa ở trang Cài đặt AI")
    body: dict = {"model": model, "prompt": prompt, "n": 1, "response_format": "b64_json"}
    if reference is None:
        body["aspect_ratio"] = "3:2"
    else:
        data = base64.b64encode(reference).decode()
        body["input_references"] = [{"type": "image_url", "image_url": {"url": f"data:{mime};base64,{data}"}}]
    own_client = client is None
    client = client or httpx.Client(timeout=300)
    try:
        response = client.post(f"{BASE_URL}/images", headers={"Authorization": f"Bearer {key}"}, json=body)
        response.raise_for_status()
        image = base64.b64decode(response.json()["data"][0]["b64_json"], validate=True)
        result_mime = _image_mime(image)
        if not result_mime:
            raise ApiError(502, "MUSE_NO_IMAGE", "Muse không trả về ảnh PNG, JPEG hoặc WebP")
        return image, result_mime
    except httpx.HTTPStatusError as error:
        raise ApiError(502, "MUSE_REFUSED", _refusal(error.response)) from error
    except httpx.TimeoutException as error:
        raise ApiError(504, "MUSE_TIMEOUT", "Muse tạo ảnh quá lâu, hãy thử lại") from error
    except httpx.HTTPError as error:
        raise ApiError(502, "MUSE_CONNECTION_FAILED", "Không kết nối được OpenRouter để tạo ảnh") from error
    except (ValueError, LookupError, TypeError) as error:
        raise ApiError(502, "MUSE_RESPONSE_INVALID", "Phản hồi của Muse không chứa ảnh hợp lệ") from error
    finally:
        if own_client:
            client.close()


def _refusal(response: httpx.Response) -> str:
    known = {
        401: "OpenRouter từ chối khóa. Kiểm tra lại khóa ở trang Cài đặt AI",
        402: "Tài khoản OpenRouter hết tiền. Nạp thêm tại openrouter.ai/settings/credits",
        429: "Muse đang quá tải, hãy thử lại sau ít phút",
    }
    if response.status_code in known:
        return known[response.status_code]
    try:
        reason = str(response.json()["error"]["message"])[:200]
    except (ValueError, LookupError, TypeError):
        reason = ""
    return f"Muse trả HTTP {response.status_code}" + (f": {reason}" if reason else "")


def check_key(key: str, client: httpx.Client) -> dict:
    """Asks OpenRouter about the key; makes no picture and costs nothing."""
    try:
        response = client.get(f"{BASE_URL}/key", headers={"Authorization": f"Bearer {key}"})
        if response.status_code in (401, 403):
            return {"status": "unauthorized", "message": "OpenRouter từ chối khóa. Kiểm tra lại khóa ở trang Cài đặt AI."}
        response.raise_for_status()
        left = response.json()["data"].get("limit_remaining")
        account = client.get(f"{BASE_URL}/credits", headers={"Authorization": f"Bearer {key}"})
        money = account.json()["data"] if account.is_success else None
        broke = money is not None and money["total_credits"] - money["total_usage"] <= 0
    except (httpx.HTTPError, ValueError, LookupError, TypeError, AttributeError):
        return {"status": "error", "message": "Chưa kiểm tra được khóa OpenRouter, hãy thử lại."}
    if broke:
        return {"status": "not_ready", "message": "Tài khoản OpenRouter hết tiền. Nạp thêm tại openrouter.ai/settings/credits."}
    if left is not None and left <= 0:
        return {"status": "not_ready", "message": "Khóa OpenRouter đã dùng hết hạn mức. Tăng hạn mức tại openrouter.ai."}
    return {"status": "ready", "message": "Muse đã sẵn sàng tạo ảnh qua OpenRouter."}
