"""OpenAI image editing provider."""

import base64

import httpx

from writer.errors import ApiError


def generate_image(api_key: str, model: str, reference: bytes, mime: str, shot: str,
                   http: httpx.Client | None = None) -> tuple[bytes, str]:
    if not api_key:
        raise ApiError(409, "OPENAI_NOT_CONFIGURED", "Thiếu OPENAI_API_KEY trong apps/writer/.env")
    prompt = (
        "Create a realistic product marketing image using the attached real Hupuna product photo. "
        "Preserve the product's shape, color, cardboard texture, printed text and logo as closely "
        "as possible. Change only the setting, background and lighting to fit this scene: " + shot + ". "
        "Do not invent labels, certifications or additional products."
    )
    client = http or httpx.Client(timeout=180)
    try:
        extension = {"image/jpeg": "jpg", "image/webp": "webp"}.get(mime, "png")
        response = client.post(
            "https://api.openai.com/v1/images/edits",
            headers={"Authorization": f"Bearer {api_key}"},
            data={"model": model, "prompt": prompt, "size": "1024x1024", "quality": "low",
                  "output_format": "png"},
            files={"image[]": (f"reference.{extension}", reference, mime)},
        )
        if response.status_code in (401, 403):
            raise ApiError(502, "OPENAI_ACCESS_DENIED", "OpenAI từ chối key hoặc tổ chức chưa được cấp quyền dùng model ảnh")
        if response.status_code == 429:
            raise ApiError(502, "OPENAI_QUOTA", "OpenAI báo hết hạn mức hoặc giới hạn yêu cầu")
        if response.status_code == 400:
            raise ApiError(502, "OPENAI_BAD_REQUEST", "OpenAI không chấp nhận model, ảnh tham chiếu hoặc yêu cầu")
        if response.status_code >= 500:
            raise ApiError(502, "OPENAI_UNAVAILABLE", "OpenAI đang lỗi hoặc quá tải; hãy thử lại sau")
        response.raise_for_status()
        item = (response.json().get("data") or [{}])[0]
        encoded = item.get("b64_json")
        if encoded:
            return base64.b64decode(encoded, validate=True), "image/png"
        image_url = item.get("url")
        if image_url:
            result = client.get(image_url)
            result.raise_for_status()
            result_mime = result.headers.get("content-type", "").split(";", 1)[0].lower()
            if result_mime in ("image/png", "image/jpeg"):
                return result.content, result_mime
    except ApiError:
        raise
    except httpx.TimeoutException as error:
        raise ApiError(504, "OPENAI_TIMEOUT", "OpenAI tạo ảnh quá lâu; hãy thử lại") from error
    except (httpx.HTTPError, ValueError, KeyError, IndexError) as error:
        raise ApiError(502, "OPENAI_IMAGE_FAILED", "Không đọc được phản hồi tạo ảnh từ OpenAI") from error
    finally:
        if http is None:
            client.close()
    raise ApiError(502, "OPENAI_NO_IMAGE", "OpenAI không trả về ảnh")
