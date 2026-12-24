"""Openly licensed pictures from Openverse: licence checked here, file fetched from Openverse only."""

from io import BytesIO
from uuid import UUID

import httpx
from PIL import Image, ImageOps

from writer.errors import ApiError
from writer.models import ImageCredit

OPENVERSE = "https://api.openverse.org/v1/images"
LICENSES = {"cc0": "CC0", "pdm": "Phạm vi công cộng", "by": "CC BY", "by-sa": "CC BY-SA"}
MAX_BYTES = 15_000_000
MAX_WIDTH = 1600


def fetch_free_image(image_id: str, http: httpx.Client | None = None) -> tuple[ImageCredit, bytes]:
    """The credit line and the picture as WebP, at most 1600 px wide."""
    try:
        base = f"{OPENVERSE}/{UUID(image_id)}"
    except ValueError:
        raise ApiError(400, "INVALID_IMAGE", "Mã ảnh không hợp lệ") from None
    client = http or httpx.Client(timeout=60, follow_redirects=False)
    try:
        answer = client.get(f"{base}/")
        if answer.status_code == 404:
            raise ApiError(404, "IMAGE_NOT_FOUND", "Kho ảnh không còn ảnh này")
        answer.raise_for_status()
        credit = _credit(answer.json())
        content = bytearray()
        with client.stream("GET", f"{base}/thumb/", params={"full_size": "true"}) as response:
            response.raise_for_status()
            for chunk in response.iter_bytes():
                content.extend(chunk)
                if len(content) > MAX_BYTES:
                    raise ApiError(400, "IMAGE_TOO_LARGE", "Ảnh này quá nặng, hãy chọn ảnh khác")
    except (httpx.HTTPError, ValueError) as error:
        raise ApiError(502, "FREE_IMAGE_UNAVAILABLE", "Không tải được ảnh từ kho Openverse, hãy thử lại") from error
    finally:
        if http is None:
            client.close()
    return credit, _webp(bytes(content))


def _credit(data: dict) -> ImageCredit:
    code = data.get("license")
    if code not in LICENSES:
        raise ApiError(400, "LICENSE_NOT_ALLOWED", "Giấy phép của ảnh này không cho dùng trên website bán hàng")
    source = str(data.get("foreign_landing_url") or "")
    if not source.startswith(("https://", "http://")):
        raise ApiError(400, "LICENSE_NOT_ALLOWED", "Ảnh này không có trang nguồn để ghi công")
    version = data.get("license_version") if code != "pdm" else None
    return ImageCredit(id=str(data["id"]), title=data.get("title") or "", creator=data.get("creator") or "",
                       license=" ".join(filter(None, (LICENSES[code], version))),
                       license_url=data.get("license_url") or "", source_url=source)


def _webp(data: bytes) -> bytes:
    try:
        with Image.open(BytesIO(data)) as opened:
            image = ImageOps.exif_transpose(opened).convert("RGB")
    except (OSError, ValueError, Image.DecompressionBombError) as error:
        raise ApiError(400, "INVALID_IMAGE", "File của ảnh này bị lỗi, hãy chọn ảnh khác") from error
    image.thumbnail((MAX_WIDTH, MAX_WIDTH * 2))
    out = BytesIO()
    image.save(out, format="WEBP", quality=82)
    return out.getvalue()
