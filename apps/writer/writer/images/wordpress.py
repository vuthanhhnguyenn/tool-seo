"""Upload generated article images to WordPress Media Library via REST API."""

import re
import unicodedata

import httpx

from writer.errors import ApiError

EXT_BY_MIME = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}


def safe_seo_filename(filename: str | None, fallback: str, mime: str) -> str:
    ext = EXT_BY_MIME.get(mime, "jpg")
    raw = (filename or "").strip() or fallback
    stem = re.sub(r"\.(?:jpe?g|png|webp)$", "", raw, flags=re.IGNORECASE)
    stem = stem.replace("đ", "d").replace("Đ", "d")
    stem = unicodedata.normalize("NFD", stem)
    stem = "".join(c for c in stem if unicodedata.category(c) != "Mn")
    stem = re.sub(r"[^a-z0-9]+", "-", stem.lower()).strip("-")
    stem = (stem or "hupuna-image")[:80]
    return f"{stem}.{ext}"


def upload_to_wordpress(
    base_url: str,
    username: str,
    app_password: str,
    data: bytes,
    mime: str,
    filename: str,
    alt_text: str,
    http: httpx.Client | None = None,
) -> str:
    clean_base = base_url.strip().rstrip("/")
    if not clean_base.startswith(("https://", "http://")):
        raise ApiError(400, "WP_NOT_CONFIGURED", "WP_BASE_URL không hợp lệ trong apps/writer/writer/images/.env")
    if not username.strip() or not app_password.strip():
        raise ApiError(
            409,
            "WP_NOT_CONFIGURED",
            "Thiếu WP_USERNAME hoặc WP_APP_PASSWORD trong apps/writer/writer/images/.env",
        )

    endpoint = f"{clean_base}/wp-json/wp/v2/media"
    auth = (username.strip(), app_password.strip())
    headers = {
        "Content-Disposition": f'attachment; filename="{filename}"',
        "Content-Type": mime,
    }
    client = http or httpx.Client(timeout=45, follow_redirects=False)
    try:
        res = client.post(endpoint, content=data, headers=headers, auth=auth)
        if res.status_code in (401, 403):
            raise ApiError(
                401,
                "WP_AUTH_FAILED",
                "WordPress từ chối đăng nhập. Kiểm tra WP_USERNAME, WP_APP_PASSWORD và quyền upload ảnh.",
            )
        if res.status_code >= 400:
            raise ApiError(502, "WP_UPLOAD_FAILED", f"WordPress trả lỗi HTTP {res.status_code} khi tải ảnh lên.")
        payload = res.json()
        source_url = str(payload.get("source_url") or "").strip()
        media_id = payload.get("id")
        if not source_url.startswith(("https://", "http://")):
            raise ApiError(502, "WP_UPLOAD_FAILED", "WordPress không trả về đường dẫn ảnh sau khi tải lên.")

        if media_id is not None and alt_text.strip():
            try:
                client.post(
                    f"{endpoint}/{media_id}",
                    json={"alt_text": alt_text.strip()},
                    auth=auth,
                )
            except httpx.HTTPError:
                pass
        return source_url
    except ApiError:
        raise
    except httpx.HTTPError as error:
        raise ApiError(502, "WP_UNREACHABLE", f"Không kết nối được tới WordPress: {error}") from error
    finally:
        if http is None:
            client.close()
