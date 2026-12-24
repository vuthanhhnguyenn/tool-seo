"""Pictures from the free libraries: the API checks the licence and hands over the file."""

import base64
import binascii
from io import BytesIO

from PIL import Image, ImageOps
from pydantic import ValidationError

from writer.be_client import BeClient, BeError
from writer.errors import ApiError
from writer.models import ImageCredit

MAX_WIDTH = 1600


def fetch_free_image(be: BeClient, image_id: str) -> tuple[ImageCredit, bytes]:
    """The credit line and the picture as WebP, at most 1600 px wide."""
    try:
        answer = be.free_image(image_id)
        credit = ImageCredit.model_validate(answer["credit"])
        data = base64.b64decode(answer["data"], validate=True)
    except BeError as error:
        raise ApiError(502, "FREE_IMAGE_UNAVAILABLE", str(error)) from error
    except (KeyError, TypeError, ValidationError, binascii.Error) as error:
        raise ApiError(502, "FREE_IMAGE_UNAVAILABLE", "Không tải được ảnh này, hãy chọn ảnh khác") from error
    try:
        with Image.open(BytesIO(data)) as opened:
            image = ImageOps.exif_transpose(opened).convert("RGB")
    except (OSError, ValueError, Image.DecompressionBombError) as error:
        raise ApiError(400, "INVALID_IMAGE", "File của ảnh này bị lỗi, hãy chọn ảnh khác") from error
    image.thumbnail((MAX_WIDTH, MAX_WIDTH * 2))
    out = BytesIO()
    image.save(out, format="WEBP", quality=82)
    return credit, out.getvalue()
