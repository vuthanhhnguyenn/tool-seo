"""Text-to-image through OpenCode Console's Gemini-compatible image endpoint."""

import base64

import httpx

from writer.errors import ApiError


def generate_image(key: str, model: str, prompt: str, client: httpx.Client | None = None, base_url: str = "https://opencode.ai/inference/google/v1beta") -> tuple[bytes, str]:
    if not key:
        raise ApiError(409, "IMAGE_KEY_MISSING", "Thiếu OPENCODE_IMAGE_API_KEY trong apps/writer/.env")
    if model not in ("gemini-nano-banana-2.1", "gemini-nano-banana-3"):
        raise ApiError(400, "IMAGE_MODEL_INVALID", "Model ảnh OpenCode không được hỗ trợ")
    if base_url.rstrip("/") != "https://opencode.ai/inference/google/v1beta":
        raise ApiError(400, "IMAGE_BASE_URL_INVALID", "OPENCODE_IMAGE_BASE_URL cần là https://opencode.ai/inference/google/v1beta")
    own_client = client is None
    client = client or httpx.Client(timeout=180)
    try:
        response = client.post(
            f"{base_url.rstrip('/')}/models/{model}:generateContent",
            headers={"Authorization": f"Bearer {key}"},
            json={
                "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                "generationConfig": {"responseModalities": ["IMAGE"]},
            },
        )
        if response.status_code in (401, 403):
            raise ApiError(502, "IMAGE_KEY_REJECTED", "OpenCode từ chối key tạo ảnh hoặc quyền dùng model")
        if response.status_code == 402:
            raise ApiError(502, "IMAGE_BALANCE_REQUIRED", "Tài khoản OpenCode chưa có số dư để tạo ảnh")
        response.raise_for_status()
        for candidate in response.json().get("candidates", []):
            for part in candidate.get("content", {}).get("parts", []):
                inline = part.get("inlineData") or part.get("inline_data") or {}
                mime = inline.get("mimeType") or inline.get("mime_type")
                if mime in ("image/png", "image/jpeg", "image/webp") and inline.get("data"):
                    try:
                        image = base64.b64decode(inline["data"], validate=True)
                    except (ValueError, TypeError):
                        break
                    if image and len(image) <= 10_000_000:
                        return image, mime
        raise ApiError(502, "IMAGE_GENERATION_FAILED", "OpenCode không trả ảnh hợp lệ")
    except httpx.HTTPStatusError as error:
        raise ApiError(502, "IMAGE_PROVIDER_FAILED", f"OpenCode trả HTTP {error.response.status_code}") from error
    except httpx.HTTPError as error:
        raise ApiError(502, "IMAGE_PROVIDER_FAILED", "Không kết nối được OpenCode để tạo ảnh") from error
    finally:
        if own_client:
            client.close()
