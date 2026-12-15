"""One reference-guided image edit through the Gemini API."""

import base64

import httpx

from writer.errors import ApiError


def generate_image(api_key: str, model: str, reference: bytes, mime: str, shot: str,
                   http: httpx.Client | None = None) -> tuple[bytes, str]:
    if not api_key:
        raise ApiError(409, "GEMINI_NOT_CONFIGURED", "Thiếu GEMINI_API_KEY trong apps/writer/.env")
    prompt = (
        "Create a product marketing image using the attached REAL Hupuna product photo as reference. "
        "Keep the product's shape, color, printed text and logo exactly as in the reference. "
        "Change only the setting, background and lighting to fit this scene: " + shot + ". "
        "Do not invent packaging specifications, labels, certifications or extra products. "
        "Do not add new text or redraw the logo. Output one image."
    )
    payload = {"contents": [{"role": "user", "parts": [
        {"inlineData": {"mimeType": mime, "data": base64.b64encode(reference).decode("ascii")}},
        {"text": prompt},
    ]}], "generationConfig": {"responseModalities": ["TEXT", "IMAGE"]}}
    client = http or httpx.Client(timeout=120)
    try:
        response = client.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            headers={"x-goog-api-key": api_key}, json=payload,
        )
        if response.status_code in (401, 403):
            raise ApiError(502, "GEMINI_ACCESS_DENIED", "Gemini từ chối key hoặc quyền dùng model tạo ảnh")
        if response.status_code == 429:
            raise ApiError(502, "GEMINI_QUOTA", "Gemini báo hết hạn mức hoặc quá nhiều yêu cầu tạo ảnh")
        if response.status_code == 400:
            raise ApiError(502, "GEMINI_BAD_REQUEST", "Gemini không chấp nhận ảnh tham chiếu hoặc yêu cầu tạo ảnh")
        if response.status_code >= 500:
            raise ApiError(502, "GEMINI_UNAVAILABLE", "Gemini đang lỗi hoặc quá tải; hãy thử lại sau")
        response.raise_for_status()
        parts = response.json().get("candidates", [{}])[0].get("content", {}).get("parts", [])
        for part in parts:
            inline = part.get("inlineData") or {}
            if inline.get("mimeType") in ("image/png", "image/jpeg") and inline.get("data"):
                return base64.b64decode(inline["data"], validate=True), inline["mimeType"]
    except httpx.TimeoutException as error:
        raise ApiError(504, "GEMINI_TIMEOUT", "Gemini tạo ảnh quá lâu; hãy thử lại") from error
    except (httpx.HTTPError, ValueError, KeyError, IndexError) as error:
        raise ApiError(502, "GEMINI_IMAGE_FAILED", "Không đọc được phản hồi tạo ảnh từ Gemini") from error
    finally:
        if http is None:
            client.close()
    raise ApiError(502, "GEMINI_NO_IMAGE", "Gemini không trả ảnh; hãy thử lại với ảnh tham chiếu khác")
