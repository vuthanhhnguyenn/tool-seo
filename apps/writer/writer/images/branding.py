from __future__ import annotations

from io import BytesIO
from pathlib import Path

from PIL import Image, ImageOps


_LOGO_PATH = Path(__file__).resolve().parent / "assets" / "hupuna-logo-800.png"
_MIME_FORMATS = {
    "image/png": "PNG",
    "image/jpeg": "JPEG",
    "image/webp": "WEBP",
}


def add_hupuna_watermark(image_data: bytes, mime: str) -> bytes:
    image_format = _MIME_FORMATS.get(mime)
    if not image_format:
        raise ValueError(f"Unsupported generated image MIME type: {mime}")

    with Image.open(BytesIO(image_data)) as source:
        icc_profile = source.info.get("icc_profile")
        image = ImageOps.exif_transpose(source).convert("RGBA")

    with Image.open(_LOGO_PATH) as source_logo:
        logo = source_logo.convert("RGBA")

    visible_bounds = logo.getchannel("A").getbbox()
    if visible_bounds is None:
        raise ValueError("Hupuna logo has no visible pixels")
    logo = logo.crop(visible_bounds)

    margin_x = round(image.width * 0.02)
    margin_y = round(image.height * 0.035)
    max_width = max(1, image.width - 2 * margin_x)
    max_height = max(1, image.height - 2 * margin_y)
    aspect = logo.width / logo.height
    logo_width = min(round(image.width * 0.185), max_width, round(max_height * aspect))
    logo_width = max(1, logo_width)
    logo_height = max(1, round(logo_width / aspect))
    logo = logo.resize((logo_width, logo_height), Image.Resampling.LANCZOS)
    image.alpha_composite(logo, (image.width - margin_x - logo_width, margin_y))

    output = BytesIO()
    options = {"icc_profile": icc_profile} if icc_profile else {}
    if image_format == "JPEG":
        flattened = Image.new("RGB", image.size, "white")
        flattened.paste(image, mask=image.getchannel("A"))
        flattened.save(output, format=image_format, quality=95, subsampling=0, **options)
    else:
        image.save(output, format=image_format, quality=95, **options)
    return output.getvalue()
