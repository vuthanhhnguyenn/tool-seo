import base64
import binascii
import hmac
import json
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import Field

from writer import views
from writer.context import tagged
from writer.errors import ApiError
from writer.images.find import FoundImages
from writer.images.muse2api import _image_mime
from writer.images.muse_worker import MAX_BYTES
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
    return _images(request).muse_status()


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


def _worker_only(request: Request, authorization: str = Header(default="")) -> None:
    key = request.app.state.image_settings.muse_worker_key
    if not key or not hmac.compare_digest(authorization.encode(), f"Bearer {key}".encode()):
        raise HTTPException(status_code=401, detail="Invalid worker key")


class WorkerReady(Camel):
    ready: bool
    busy: bool = False


@standalone_router.post("/worker/claim", dependencies=[Depends(_worker_only)])
def claim_muse_job(request: Request, body: WorkerReady) -> dict:
    job = _images(request).muse_jobs().claim(body.ready, body.busy)
    if not job:
        return {}
    reference = job["reference"]
    return {"id": job["_id"], "prompt": job["prompt"], "reference": reference and
            f"data:{job['mime']};base64,{base64.b64encode(reference).decode()}"}


class WorkerResult(Camel):
    data_base64: str | None = None
    error: str | None = Field(default=None, max_length=300)


@standalone_router.post("/worker/{job_id}/result", dependencies=[Depends(_worker_only)])
def finish_muse_job(request: Request, job_id: str, body: WorkerResult) -> dict:
    image = None
    if body.data_base64:
        if len(body.data_base64) > MAX_BYTES * 4 // 3 + 4:
            raise ApiError(400, "IMAGE_TOO_LARGE", "Ảnh lớn quá 12 MB")
        try:
            image = base64.b64decode(body.data_base64, validate=True)
        except binascii.Error:
            raise ApiError(400, "INVALID_IMAGE", "Dữ liệu ảnh không hợp lệ") from None
        if not _image_mime(image):
            raise ApiError(400, "INVALID_IMAGE", "Chỉ nhận ảnh PNG, JPEG hoặc WebP")
    return {"kept": _images(request).muse_jobs().finish(job_id, image, body.error or "không rõ lý do")}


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


class GenerateTextRequest(PreviewRequest):
    accept: bool = False
    request_id: str | None = Field(default=None, min_length=1, max_length=100)
    change: str | None = Field(default=None, min_length=1, max_length=1000)


@router.post("/images/{index}/generate-text")
def generate_text(request: Request, article_id: int, index: int, body: GenerateTextRequest,
                  user: str = User) -> ArticleDetail:
    _images(request).generate_text(article_id, index, body.draft_version_id, body.accept, body.request_id, body.change)
    return views.detail(request.app.state.store, article_id)


@standalone_router.post("/requests/{request_id}/cancel", status_code=204)
def cancel_image_request(request: Request, request_id: str, user: str = User) -> None:
    request.app.state.store.cancel_image_request(request_id)


@router.put("/images")
def save_images(request: Request, article_id: int, body: ImageSelection, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _images(request).replace(article_id, body.images))
    return views.detail(request.app.state.store, article_id)


class ImageMeta(Camel):
    """Only the fields sent are changed; null clears the caption or the place."""
    shot: str = Field(default="", max_length=1000)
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


class EarlierImage(Camel):
    image_id: str


@router.post("/images/{index}/use-version")
def use_image_version(request: Request, article_id: int, index: int, body: EarlierImage,
                      user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _images(request).use_version(article_id, index, body.image_id))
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


class PublishedImage(Camel):
    image_id: str
    url: str
    width: int = Field(gt=0)
    height: int = Field(gt=0)


@router.post("/images/published")
def mark_image_published(request: Request, article_id: int, body: PublishedImage, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _images(request).mark_published(
        article_id, body.image_id, body.url, body.width, body.height))
    return views.detail(request.app.state.store, article_id)


@router.post("/images/publish-wp")
def publish_images_to_wp(request: Request, article_id: int, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _images(request).publish_to_wordpress(article_id))
    return views.detail(request.app.state.store, article_id)


@router.get("/images/generated/{image_id}")
def read_generated_image(request: Request, article_id: int, image_id: str, user: str = User) -> FileResponse:
    path, mime = _images(request).file(article_id, image_id)
    return FileResponse(path, media_type=mime)
