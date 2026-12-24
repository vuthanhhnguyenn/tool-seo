import base64
import binascii
import json
from typing import Literal

from fastapi import APIRouter, Query, Request
from fastapi.responses import FileResponse
from pydantic import Field

from writer import views
from writer.context import tagged
from writer.errors import ApiError
from writer.images.find import FoundImages
from writer.images.service import ImageService
from writer.llm import LlmError
from writer.models import ArticleDetail, Camel, ImageIdea
from writer.prompts import load_prompt
from writer.routes_articles import User, _held

router = APIRouter(prefix="/writing/articles/{article_id}")
standalone_router = APIRouter(prefix="/images")


def _images(request: Request) -> ImageService:
    state = request.app.state
    return ImageService(state.store, state.be, state.llm, state.settings, state.image_settings)


@standalone_router.get("")
def list_standalone_images(
    request: Request,
    limit: int = Query(default=12, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    q: str | None = None,
    user: str = User,
) -> dict:
    items, total = request.app.state.store.list_standalone_images_page(limit, offset, q)
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@standalone_router.get("/muse-status")
def standalone_muse_status(request: Request, user: str = User) -> dict:
    """`required`: new pictures cannot be made without this gateway."""
    required = request.app.state.image_settings.text_image_provider.lower() == "muse2api"
    return _images(request).muse_gateway_status() | {"required": required}


class StandaloneGenerateRequest(Camel):
    prompt: str = Field(min_length=1, max_length=2000)


class StandaloneEditRequest(Camel):
    prompt: str = Field(min_length=1, max_length=2000)


class StandaloneSuggestionRequest(Camel):
    topic: str = Field(min_length=3, max_length=2000)


class StandaloneImageSuggestion(Camel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=10, max_length=600)


class StandaloneSuggestionResponse(Camel):
    brief: str = Field(min_length=10, max_length=400)
    suggestions: list[StandaloneImageSuggestion] = Field(min_length=3, max_length=6)


@standalone_router.post("/suggestions")
def suggest_standalone_scenes(request: Request, body: StandaloneSuggestionRequest,
                              user: str = User) -> dict:
    try:
        result = request.app.state.llm.json_call(
            "standalone-images",
            load_prompt("image-library", task="image-ideas"),
            [],
            tagged("chu_de", body.topic.strip()),
            StandaloneSuggestionResponse,
            2200,
        )
    except LlmError as error:
        raise ApiError(502, "IMAGE_IDEAS_FAILED", str(error)) from error
    return result.model_dump(by_alias=True)


@standalone_router.post("/generate")
def generate_standalone_image(request: Request, body: StandaloneGenerateRequest,
                              user: str = User) -> dict:
    return _images(request).generate_standalone(body.prompt.strip())


@standalone_router.post("/{image_id}/edit")
def edit_standalone_image(request: Request, image_id: str, body: StandaloneEditRequest,
                          user: str = User) -> dict:
    return _images(request).edit_standalone(image_id, body.prompt.strip())


@standalone_router.get("/generated/{image_id}")
def read_standalone_image(request: Request, image_id: str, user: str = User) -> FileResponse:
    path, mime = _images(request).standalone_file(image_id)
    return FileResponse(path, media_type=mime)


@router.post("/images")
def suggest_images(request: Request, article_id: int, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _images(request).suggest(article_id))
    return views.detail(request.app.state.store, article_id)


class ImageSelection(Camel):
    images: list[ImageIdea]


class ImageSelected(Camel):
    selected: bool


class PreviewRequest(Camel):
    draft_version_id: int


@router.post("/images/auto-preview")
def auto_preview(request: Request, article_id: int, body: PreviewRequest, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _images(request).auto_preview(article_id, body.draft_version_id))
    return views.detail(request.app.state.store, article_id)


@router.post("/images/{index}/generate-text")
def generate_text(request: Request, article_id: int, index: int, body: PreviewRequest,
                  user: str = User) -> ArticleDetail:
    _images(request).generate_text(article_id, index, body.draft_version_id)
    return views.detail(request.app.state.store, article_id)


@router.put("/images")
def save_images(request: Request, article_id: int, body: ImageSelection, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _images(request).replace(article_id, body.images))
    return views.detail(request.app.state.store, article_id)


class ImageMeta(Camel):
    """Only the fields sent are changed; null clears the caption or the place."""
    alt: str = ""
    caption: str | None = None
    section_index: int | None = None
    placement: Literal["top", "bottom"] | None = None


@router.patch("/images/{index}")
def edit_image(request: Request, article_id: int, index: int, body: ImageMeta, user: str = User) -> ArticleDetail:
    fields = {name: getattr(body, name) for name in body.model_fields_set}
    _held(request, article_id, lambda: _images(request).edit_meta(article_id, index, fields))
    return views.detail(request.app.state.store, article_id)


@router.patch("/images/{index}/selection")
def select_image(request: Request, article_id: int, index: int, body: ImageSelected,
                 user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _images(request).select(article_id, index, body.selected))
    return views.detail(request.app.state.store, article_id)


class GenerateImage(Camel):
    reference_url: str


@router.post("/images/{index}/generate")
def generate_image(request: Request, article_id: int, index: int, body: GenerateImage,
                   user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _images(request).generate(article_id, index, body.reference_url))
    return views.detail(request.app.state.store, article_id)


@router.post("/images/{index}/use-real")
def use_real_image(request: Request, article_id: int, index: int, body: GenerateImage,
                   user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _images(request).use_real_image(article_id, index, body.reference_url))
    return views.detail(request.app.state.store, article_id)


class FindImages(Camel):
    indexes: list[int] | None = Field(default=None, max_length=6)


@router.post("/images/find")
def find_article_images(request: Request, article_id: int, body: FindImages, user: str = User) -> FoundImages:
    """Only proposes pictures; nothing is saved until the person picks one."""
    return _images(request).find(article_id, body.indexes)


class FreeImage(Camel):
    free_image_id: str


@router.post("/images/{index}/use-free")
def use_free_image(request: Request, article_id: int, index: int, body: FreeImage,
                   user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _images(request).use_free_image(article_id, index, body.free_image_id))
    return views.detail(request.app.state.store, article_id)


@router.post("/images/{index}/upload-real")
async def upload_real_image(request: Request, article_id: int, index: int, user: str = User) -> ArticleDetail:
    raw = await request.body()
    ctype = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if ctype == "application/json":
        try:
            payload = json.loads(raw.decode("utf-8"))
            mime = str(payload.get("contentType") or "").split(";", 1)[0].strip().lower()
            b64 = str(payload.get("dataBase64") or "").strip()
            data = base64.b64decode(b64, validate=True)
        except (UnicodeDecodeError, json.JSONDecodeError, binascii.Error, ValueError, AttributeError):
            raise ApiError(400, "INVALID_IMAGE", "Dữ liệu ảnh tải lên không hợp lệ") from None
    else:
        mime = ctype
        data = raw
    _held(request, article_id, lambda: _images(request).upload_real_image(article_id, index, mime, data))
    return views.detail(request.app.state.store, article_id)


@router.post("/images/publish-wp")
def publish_images_to_wp(request: Request, article_id: int, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _images(request).publish_to_wordpress(article_id))
    return views.detail(request.app.state.store, article_id)


@router.get("/images/generated/{image_id}")
def read_generated_image(request: Request, article_id: int, image_id: str, user: str = User) -> FileResponse:
    path, mime = _images(request).file(article_id, image_id)
    return FileResponse(path, media_type=mime)
