"""Muapi Seedream image editing provider."""

import time

import httpx

from writer.errors import ApiError


def generate_image(api_key: str, model: str, reference: bytes, mime: str, shot: str,
                   http: httpx.Client | None = None) -> tuple[bytes, str]:
    if not api_key:
        raise ApiError(409, "MUAPI_NOT_CONFIGURED", "Thiếu MUAPI_API_KEY trong apps/writer/.env")
        if model not in ("seedream-5.0-flash-edit", "bytedance-seedream-v5.0-edit"):
            raise ApiError(409, "MUAPI_MODEL_INVALID", "MUAPI_IMAGE_MODEL cần là model Seedream edit đã hỗ trợ")

    prompt = (
        "Edit the provided real Hupuna product photo into a realistic product marketing image. "
        "Preserve the product's shape, color, cardboard texture, printed text and logo as closely "
        "as possible. Change only the setting, background and lighting to fit this scene: " + shot + ". "
        "Do not invent labels, certifications or additional products."
    )
    client = http or httpx.Client(timeout=120, follow_redirects=False)
    try:
        extension = {"image/jpeg": "jpg", "image/webp": "webp"}.get(mime, "png")
        upload_response = client.post(
            "https://api.muapi.ai/api/v1/upload_file",
            headers={"x-api-key": api_key},
            files={"file": (f"reference.{extension}", reference, mime)},
        )
        if upload_response.status_code in (401, 403):
            raise ApiError(502, "MUAPI_ACCESS_DENIED", "MuAPI từ chối key hoặc quyền truy cập")
        if upload_response.status_code == 402:
            raise ApiError(502, "MUAPI_NO_CREDITS", "Tài khoản MuAPI không đủ credit")
        upload_response.raise_for_status()
        reference_url = upload_response.json().get("url")
        if not reference_url:
            raise ApiError(502, "MUAPI_BAD_RESPONSE", "MuAPI không trả URL ảnh đã tải lên")
        response = client.post(
            f"https://api.muapi.ai/api/v1/{model}",
            headers={"x-api-key": api_key},
            json={"prompt": prompt, "images_list": [reference_url], "aspect_ratio": "1:1",
                  "resolution": "1K", "output_format": "png"},
        )
        if response.status_code in (401, 403):
            raise ApiError(502, "MUAPI_ACCESS_DENIED", "MuAPI từ chối key hoặc quyền truy cập")
        if response.status_code == 402:
            raise ApiError(502, "MUAPI_NO_CREDITS", "Tài khoản MuAPI không đủ credit")
        if response.status_code == 429:
            raise ApiError(502, "MUAPI_QUOTA", "MuAPI đang giới hạn yêu cầu; hãy thử lại sau")
        if response.status_code == 400:
            raise ApiError(502, "MUAPI_BAD_REQUEST", "MuAPI không chấp nhận model hoặc ảnh tham chiếu")
        if response.status_code >= 500:
            raise ApiError(502, "MUAPI_UNAVAILABLE", "MuAPI đang lỗi hoặc quá tải; hãy thử lại sau")
        response.raise_for_status()
        result = response.json()
        request_id = result.get("request_id") or result.get("id")
        if not request_id:
            raise ApiError(502, "MUAPI_BAD_RESPONSE", "MuAPI không trả mã tác vụ tạo ảnh")

        for _ in range(60):
            status_response = client.get(
                f"https://api.muapi.ai/api/v1/predictions/{request_id}/result",
                headers={"x-api-key": api_key},
            )
            status_response.raise_for_status()
            status = status_response.json()
            state = (status.get("status") or "").lower()
            if state == "failed":
                raise ApiError(502, "MUAPI_GENERATION_FAILED", "MuAPI không tạo được ảnh từ yêu cầu này")
            if state == "completed":
                image_url = ((status.get("output") or {}).get("image_url")
                             or (status.get("output") or {}).get("url"))
                if not image_url:
                    raise ApiError(502, "MUAPI_NO_IMAGE", "MuAPI hoàn tất nhưng không trả URL ảnh")
                image_response = client.get(image_url)
                image_response.raise_for_status()
                mime = image_response.headers.get("content-type", "").split(";", 1)[0].lower()
                if mime in ("image/png", "image/jpeg"):
                    return image_response.content, mime
                raise ApiError(502, "MUAPI_NO_IMAGE", "MuAPI trả kết quả không phải PNG hoặc JPEG")
            if state not in ("queued", "pending", "processing", "in_progress"):
                raise ApiError(502, "MUAPI_BAD_RESPONSE", "MuAPI trả trạng thái tác vụ không xác định")
            time.sleep(2)
    except ApiError:
        raise
    except httpx.TimeoutException as error:
        raise ApiError(504, "MUAPI_TIMEOUT", "MuAPI tạo ảnh quá lâu; hãy thử lại") from error
    except (httpx.HTTPError, ValueError, KeyError, IndexError) as error:
        raise ApiError(502, "MUAPI_IMAGE_FAILED", "Không đọc được phản hồi tạo ảnh từ MuAPI") from error
    finally:
        if http is None:
            client.close()
    raise ApiError(504, "MUAPI_TIMEOUT", "MuAPI chưa hoàn tất tạo ảnh sau 2 phút")
