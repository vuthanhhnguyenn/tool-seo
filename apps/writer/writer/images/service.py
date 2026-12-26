import logging
from collections.abc import Callable
from io import BytesIO
from pathlib import Path
from random import choice
from urllib.parse import urlsplit
from uuid import uuid4

import httpx
from PIL import Image
from pydantic import Field
from pymongo.errors import PyMongoError

from writer import templates, views
from writer.be_client import BeError
from writer.context import tagged
from writer.draft_service import DraftService, current_draft
from writer.errors import ApiError
from writer.images import brief
from writer.images.branding import add_hupuna_watermark
from writer.images.find import FoundImages, find_images
from writer.images.free import fetch_free_image
from writer.images.gemini import generate_image
from writer.images.ideas import suggest_ideas
from writer.images.hhtech import generate_image as generate_hhtech_image
from writer.images.muse_worker import CANCELLED, MuseJobs
from writer.images.muapi import generate_image as generate_muapi_image
from writer.images.muse2api import _image_mime, generate_image as generate_muse2api_image
from writer.images.openai import generate_image as generate_openai_image
from writer.images import openrouter
from writer.images.opencode import generate_image as generate_opencode_image
from writer.images.wordpress import safe_seo_filename, upload_to_wordpress
from writer.llm import LlmError
from writer.models import Camel, ImageIdea, ImageVersion
from writer.outline_service import current_outline, dump


log = logging.getLogger(__name__)

MAX_VERSIONS = 5

IMAGE_SOURCES = ("gpt-image-2", "grok-imagine-image", "muse")


def _versions(image: ImageIdea) -> list[ImageVersion] | None:
    """The kept pictures once the present one is replaced too."""
    kept = image.versions or []
    if image.generated_image_id:
        kept = [ImageVersion(**{name: getattr(image, name) for name in ImageVersion.model_fields}),
                *(v for v in kept if v.generated_image_id != image.generated_image_id)]
    return kept[:MAX_VERSIONS] or None


class ImageService(DraftService):
    image_dir = Path(__file__).resolve().parents[2] / "data" / "generated-images"

    def __init__(self, store, be, llm, settings, image_settings, http: httpx.Client | None = None):
        super().__init__(store, be, llm, settings.writer_concurrency)
        self.settings = settings
        self.image_settings = image_settings
        self.http = http

    @staticmethod
    def _brand_generated_image(image: bytes, mime: str) -> bytes:
        try:
            return add_hupuna_watermark(image, mime)
        except (OSError, ValueError) as error:
            raise ApiError(
                502,
                "IMAGE_WATERMARK_FAILED",
                "Không thể đóng logo Hupuna lên ảnh được tạo",
            ) from error

    def _openrouter_key(self) -> str:
        """The key set for this server, else the one on the AI settings page."""
        if self.image_settings.openrouter_api_key.strip():
            return self.image_settings.openrouter_api_key.strip()
        try:
            providers = self.be.ai_providers()
        except BeError as error:
            raise ApiError(502, "MUSE_KEY_UNAVAILABLE", "Chưa đọc được khóa OpenRouter từ trang Cài đặt AI, hãy thử lại") from error
        return next((p["apiKey"] for p in providers if openrouter.is_openrouter(p.get("baseUrl") or "")), "")

    def muse_jobs(self) -> MuseJobs:
        return MuseJobs(self.store.articles.database)

    def _muse(self, prompt: str, reference: bytes | None = None, mime: str = "image/png",
              cancelled: Callable[[], bool] = lambda: False) -> tuple[bytes, str]:
        if "muse_worker" == (self.image_settings.image_provider if reference else self.image_settings.text_image_provider).lower():
            return self.muse_jobs().generate(prompt, reference, mime, cancelled=cancelled)
        return openrouter.generate_image(self._openrouter_key(), self.image_settings.openrouter_image_model,
                                         prompt, reference, mime, self.http)

    def _keep(self, name: str, article_id: int | None, image: bytes) -> None:
        """Copies a picture to the database. Losing the copy must not lose a picture already paid for."""
        try:
            with Image.open(BytesIO(image)) as opened:
                copy = opened.convert("RGB")
            copy.thumbnail((1600, 3200))
            out = BytesIO()
            copy.save(out, format="WEBP", quality=85)
            self.store.save_image_file(name, article_id, out.getvalue())
        except (OSError, ValueError, PyMongoError):
            log.warning("Không lưu được bản sao ảnh %s", name, exc_info=True)

    def _restored(self, name: str, folder: Path) -> Path | None:
        data = self.store.image_file(name)
        if data is None:
            return None
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{name}.webp"
        path.write_bytes(data)
        return path

    def muse_status(self) -> dict:
        """`required`: new pictures cannot be made without this service."""
        provider = self.image_settings.text_image_provider.lower()
        if provider == "muse_worker":
            return self.muse_jobs().status() | {"required": True, "provider": provider}
        if provider != "muse":
            return self.muse_gateway_status() | {"required": provider == "muse2api"}
        about = {"required": True, "provider": provider}
        try:
            key = self._openrouter_key()
        except ApiError as error:
            return {"status": "error", "message": error.message} | about
        if not key:
            return {"status": "not_configured",
                    "message": "Chưa có khóa OpenRouter. Thêm khóa ở trang Cài đặt AI để tạo ảnh bằng Muse."} | about
        with httpx.Client(timeout=4) as client:
            return openrouter.check_key(key, client) | about

    def muse_gateway_status(self) -> dict:
        key = self.image_settings.muse2api_api_key
        base_url = self.image_settings.muse2api_base_url.rstrip("/")
        if not key:
            return {"status": "not_configured", "message": "Thiếu MUSE2API_API_KEY trong apps/writer/writer/images/.env."}

        try:
            with httpx.Client(timeout=httpx.Timeout(4, connect=1.5)) as client:
                response = client.get(f"{base_url}/models", headers={"Authorization": f"Bearer {key}"})
                if response.status_code in (401, 403):
                    return {"status": "unauthorized", "message": "Muse gateway đang chạy nhưng từ chối API key của Writer. Hãy đối chiếu key trong apps/writer/writer/images/.env với gateway."}
                if not response.is_success:
                    return {"status": "error", "message": f"Muse gateway trả HTTP {response.status_code} khi kiểm tra kết nối."}

                root_url = base_url[:-3] if base_url.endswith("/v1") else base_url
                try:
                    readiness = client.get(f"{root_url}/readyz").json()
                except (httpx.HTTPError, ValueError):
                    return {"status": "connected", "message": "Muse gateway và API key đang phản hồi; gateway không cung cấp trạng thái sẵn sàng chi tiết."}

                if not isinstance(readiness, dict):
                    return {"status": "connected", "message": "Muse gateway và API key đang phản hồi; chưa đọc được trạng thái account pool."}
                if readiness.get("ready") is False:
                    return {"status": "not_ready", "message": "Gateway đang chạy nhưng Muse driver hoặc account pool chưa sẵn sàng. Kiểm tra trạng thái tài khoản/session trong dashboard Muse gateway."}
                if readiness.get("ready") is True:
                    return {"status": "ready", "message": "Muse gateway, API key và account pool đang sẵn sàng."}
                return {"status": "connected", "message": "Muse gateway và API key đang phản hồi; chưa xác định được trạng thái account pool."}
        except httpx.TimeoutException:
            return {"status": "disconnected", "message": "Muse gateway không phản hồi trong thời hạn kiểm tra."}
        except httpx.ConnectError:
            return {"status": "disconnected", "message": "Không kết nối được Muse gateway. Có thể gateway chưa chạy hoặc URL/port không truy cập được từ Writer."}
        except httpx.HTTPError:
            return {"status": "error", "message": "Có lỗi mạng khi kiểm tra Muse gateway."}

    def find(self, article_id: int, indexes: list[int] | None) -> FoundImages:
        article = views.require_article(self.store, article_id)
        images = [ImageIdea.model_validate(image) for image in article["images"]]
        wanted = [i for i, image in enumerate(images) if (
            i in indexes if indexes is not None
            else image.selected and not (image.generated_image_id or image.reference_url or image.published_url))]
        if not wanted:
            raise ApiError(400, "NO_IMAGE_PLACES", "Mọi vị trí trong bài đã có ảnh")
        draft = current_draft(self.store, article)["content"]["draft"]
        try:
            return find_images(self.llm, self.be, draft, images, wanted)
        except LlmError as error:
            raise ApiError(502, "AI_FAILED", str(error)) from error

    def use_real_image(self, article_id: int, index: int, reference_url: str) -> None:
        article = views.require_article(self.store, article_id)
        images = [ImageIdea.model_validate(image) for image in article["images"]]
        if not 0 <= index < len(images):
            raise ApiError(404, "IMAGE_NOT_FOUND", "Không có gợi ý ảnh này")
        self._require_site_url(reference_url)
        try:
            if self.http is None:
                with httpx.Client(timeout=20, follow_redirects=False) as client:
                    self._validate_reference(client, reference_url)
            else:
                self._validate_reference(self.http, reference_url)
        except ApiError as error:
            # The file is not needed here, only its address, which the website itself may have listed.
            if error.code != "REFERENCE_REFUSED" or not self.be.site_image_listed(reference_url):
                raise
        self._set_image(article_id, index, images[index].shot, generated_image_id=None, generated_model=None,
                        reference_url=reference_url, published_url=None, credit=None, pending=None)

    @staticmethod
    def _require_site_url(url: str) -> None:
        try:
            parsed = urlsplit(url)
            port = parsed.port
        except ValueError:
            raise ApiError(400, "INVALID_REFERENCE", "URL ảnh không hợp lệ") from None
        if (parsed.scheme != "https" or parsed.hostname not in ("hupuna.com", "www.hupuna.com")
                or parsed.username or parsed.password or port):
            raise ApiError(400, "INVALID_REFERENCE", "Chỉ nhận URL ảnh HTTPS trên website Hupuna")

    def mark_published(self, article_id: int, image_id: str, url: str, width: int, height: int) -> None:
        """The user put this file into the website's library; from now on the export points there."""
        self._require_site_url(url)
        images = views.require_article(self.store, article_id)["images"]
        if not any(image.get("generatedImageId") == image_id for image in images):
            raise ApiError(409, "IMAGE_CHANGED", "Ảnh này đã được thay; hãy tải lại trang")
        self._set_published(article_id, image_id, url, width, height)

    def use_free_image(self, article_id: int, index: int, free_image_id: str) -> None:
        images = views.require_article(self.store, article_id)["images"]
        if not 0 <= index < len(images):
            raise ApiError(404, "IMAGE_NOT_FOUND", "Không có gợi ý ảnh này")
        credit, data = fetch_free_image(self.be, free_image_id)
        image_id = uuid4().hex
        self._write_free(article_id, image_id, data)
        self._set_image(article_id, index, images[index]["shot"], generated_image_id=image_id, generated_model=None,
                        reference_url=None, published_url=None, credit=credit, pending=None)

    def _write_free(self, article_id: int, image_id: str, data: bytes) -> Path:
        folder = self.image_dir / str(article_id)
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{image_id}.webp"
        path.write_bytes(data)
        return path

    def upload_real_image(self, article_id: int, index: int, content_type: str, data: bytes) -> None:
        article = views.require_article(self.store, article_id)
        images = [ImageIdea.model_validate(image) for image in article["images"]]
        if not 0 <= index < len(images):
            raise ApiError(404, "IMAGE_NOT_FOUND", "Không có gợi ý ảnh này")
        if content_type not in ("image/png", "image/jpeg", "image/webp") or not data:
            raise ApiError(400, "INVALID_IMAGE", "Chỉ nhận ảnh PNG, JPEG hoặc WebP")
        if len(data) > 5_000_000:
            raise ApiError(400, "IMAGE_TOO_LARGE", "Ảnh phải nhỏ hơn 5 MB")
        signatures = {
            "image/png": data.startswith(b"\x89PNG\r\n\x1a\n"),
            "image/jpeg": data.startswith(b"\xff\xd8"),
            "image/webp": len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP",
        }
        if not signatures[content_type]:
            raise ApiError(400, "INVALID_IMAGE", "Định dạng ảnh không khớp nội dung file")
        suffix = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}[content_type]
        image_id = uuid4().hex
        folder = self.image_dir / str(article_id)
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{image_id}.{suffix}").write_bytes(data)
        self._keep(image_id, article_id, data)
        self._set_image(article_id, index, images[index].shot, generated_image_id=image_id, generated_model=None,
                        reference_url=None, published_url=None, credit=None, pending=None)

    def suggest(self, article_id: int) -> None:
        article = views.require_article(self.store, article_id)
        draft = current_draft(self.store, article)["content"]["draft"]
        outline = current_outline(self.store, article)["content"]
        cached = self._cached(article, outline)
        try:
            images = suggest_ideas(self.llm, draft, cached)
        except LlmError as error:
            raise ApiError(502, "AI_FAILED", str(error)) from error
        self.save(article_id, images)

    def save(self, article_id: int, images: list[ImageIdea]) -> None:
        self._validate(images, self._section_count(article_id))
        self.store.update_article(article_id, images=[dump(image) for image in images])

    @staticmethod
    def _validate(images: list[ImageIdea], count: int) -> None:
        if len(images) > 6 or sum(image.section_index == -1 for image in images) > 1 or any(
            image.section_index is not None and not -1 <= image.section_index < count
            or not image.shot.strip() or not image.alt.strip() or len(image.alt) > 125
            for image in images
        ):
            raise ApiError(400, "INVALID_IMAGES", "Ảnh cần có cảnh, alt và vị trí mục hợp lệ")

    def _update_images(self, article_id: int, change: Callable[[list[ImageIdea]], list[ImageIdea]]) -> None:
        """Applies `change` to the latest list and retries when a generation job wrote in between."""
        for _ in range(20):
            before = views.require_article(self.store, article_id)["images"]
            after = change([ImageIdea.model_validate(image) for image in before])
            if self.store.replace_images(article_id, before, [dump(image) for image in after]):
                return
        raise ApiError(409, "IMAGE_CHANGED", "Danh sách ảnh đang thay đổi, hãy thử lại")

    def _section_count(self, article_id: int) -> int:
        article = views.require_article(self.store, article_id)
        return len(current_draft(self.store, article)["content"]["draft"]["sections"])

    def _set_image(self, article_id: int, index: int, shot: str, **fields) -> None:
        """Changes only these fields of one image, when it is still the image the caller read."""
        def change(images: list[ImageIdea]) -> list[ImageIdea]:
            if index >= len(images) or images[index].shot != shot:
                raise ApiError(409, "IMAGE_CHANGED", "Gợi ý ảnh đã thay đổi; hãy tải lại trang")
            if "generated_image_id" in fields:
                images[index].versions = _versions(images[index])
                images[index].change = None
            for name, value in fields.items():
                setattr(images[index], name, value)
            return images

        self._update_images(article_id, change)

    def use_version(self, article_id: int, index: int, image_id: str) -> None:
        """Puts an earlier picture back. The person picked it by sight, so it needs no approval."""
        def change(images: list[ImageIdea]) -> list[ImageIdea]:
            image = images[index] if 0 <= index < len(images) else None
            chosen = next((v for v in (image and image.versions) or [] if v.generated_image_id == image_id), None)
            if chosen is None:
                raise ApiError(404, "IMAGE_NOT_FOUND", "Không còn bản ảnh này, hãy tải lại trang")
            image.versions = [v for v in _versions(image) if v.generated_image_id != image_id] or None
            for name in ImageVersion.model_fields:
                setattr(image, name, getattr(chosen, name))
            image.pending = None
            return images

        self._update_images(article_id, change)

    def replace(self, article_id: int, incoming: list[ImageIdea]) -> None:
        """Saves the list sent by the client; which file an image points to is only decided here."""
        kept = ("generated_image_id", "generated_model", "reference_url", "published_url", "published_width",
                "published_height", "credit", "pending", "change", "versions")
        self._validate(incoming, self._section_count(article_id))

        def change(current: list[ImageIdea]) -> list[ImageIdea]:
            merged = []
            for i, image in enumerate(incoming):
                same = current[i] if i < len(current) and current[i].shot == image.shot else None
                merged.append(image.model_copy(update={name: getattr(same, name, None) for name in kept}))
            return merged

        self._update_images(article_id, change)

    def edit_meta(self, article_id: int, index: int, fields: dict) -> None:
        """Changes alt, caption or place of one image. Images left on a removed section lose their place."""
        count = self._section_count(article_id)

        def change(images: list[ImageIdea]) -> list[ImageIdea]:
            if not 0 <= index < len(images):
                raise ApiError(404, "IMAGE_NOT_FOUND", "Không có gợi ý ảnh này")
            for i, image in enumerate(images):
                taken = fields.get("section_index") == -1 and image.section_index == -1
                gone = image.section_index is not None and image.section_index >= count
                if (i != index and taken) or gone:  # only one image may be the cover
                    image.section_index = image.placement = None
            for name, value in fields.items():
                setattr(images[index], name, value)
            if images[index].section_index is None or images[index].section_index < 0:
                images[index].placement = None
            self._validate(images, count)
            return images

        self._update_images(article_id, change)

    def select(self, article_id: int, index: int, selected: bool) -> None:
        images = views.require_article(self.store, article_id)["images"]
        if not 0 <= index < len(images):
            raise ApiError(404, "IMAGE_NOT_FOUND", "Không có gợi ý ảnh này")
        self._set_image(article_id, index, images[index]["shot"], selected=selected, pending=None)

    def auto_preview(self, article_id: int, draft_version_id: int) -> None:
        article = self._approved_article(article_id, draft_version_id)
        if not article["images"]:
            self.suggest(article_id)
            article = self._approved_article(article_id, draft_version_id)
        if article["images"] and not article["images"][0].get("generatedImageId"):
            self.generate_text(article_id, 0, draft_version_id)

    def generate_text(self, article_id: int, index: int, draft_version_id: int,
                      accept: bool = False, request_id: str | None = None, change: str | None = None) -> None:
        """`accept`: the user chose to let new pictures into the article without looking first.
        `change`: starts from the present picture and alters only this."""
        def cancelled() -> bool:
            return request_id is not None and self.store.image_request_cancelled(request_id)

        article = views.require_article(self.store, article_id)
        if article["draft_version_id"] != draft_version_id:
            raise ApiError(409, "IMAGE_CHANGED", "Bản bài viết đã thay đổi; hãy tạo lại gợi ý ảnh")
        images = [ImageIdea.model_validate(image) for image in article["images"]]
        if not 0 <= index < len(images):
            raise ApiError(404, "IMAGE_NOT_FOUND", "Không có gợi ý ảnh này")
        if change:
            image, mime, model = self._edited(article_id, images[index], change, cancelled)
        else:
            prompt = brief.new_picture(self.llm, images[index].shot, self._about(article, images[index]))
            image, mime, model = self._generate_from_prompt(prompt, cancelled)
        # Most providers cannot be stopped half way: what they send is thrown away instead.
        if cancelled():
            raise ApiError(409, "IMAGE_CANCELLED", CANCELLED)
        original, image = image, self._brand_generated_image(image, mime)
        selected_source = model if self.image_settings.text_image_provider.lower() == "hhtech" else None
        latest = views.require_article(self.store, article_id)
        if latest["draft_version_id"] != draft_version_id or index >= len(latest["images"]):
            raise ApiError(409, "IMAGE_CHANGED", "Gợi ý ảnh đã thay đổi; hãy tạo lại từ bản mới")
        if latest["images"][index].get("shot") != images[index].shot:
            raise ApiError(409, "IMAGE_CHANGED", "Gợi ý ảnh đã thay đổi; hãy tạo lại từ bản mới")
        suffix = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}[mime]
        image_id = uuid4().hex
        folder = self.image_dir / str(article_id)
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{image_id}.{suffix}"
        path.write_bytes(image)
        if not self.store.set_generated_image(article_id, index, draft_version_id, images[index].shot,
                                              image_id, selected_source, pending=not accept, change=change,
                                              versions=[dump(v) for v in _versions(ImageIdea.model_validate(latest["images"][index])) or []]):
            path.unlink()
            raise ApiError(409, "IMAGE_CHANGED", "Gợi ý ảnh đã thay đổi; hãy tạo lại từ bản mới")
        self._keep(image_id, article_id, image)
        self._keep(f"{image_id}.original", article_id, original)

    def _about(self, article: dict, image: ImageIdea) -> str:
        """What the picture must fit: the article, its section and what is known about the product."""
        lines = [f"Bài viết về: {article['focus_keyword']}", f"Mô tả ảnh: {image.alt}"]
        index = image.section_index
        if index is not None and index >= 0:
            sections = current_draft(self.store, article)["content"]["draft"]["sections"]
            if index < len(sections):
                lines.append(f"Mục: {sections[index]['heading']}")
        product = templates.sheets_text(templates.sheets_for(self.store, article["focus_keyword"]))
        return tagged("bai_viet", "\n".join(lines)) + (f"\n\n{tagged('san_pham', product)}" if product else "")

    def _edited(self, article_id: int, image: ImageIdea, change: str,
                cancelled: Callable[[], bool]) -> tuple[bytes, str, str | None]:
        if not image.generated_image_id or image.credit:
            raise ApiError(400, "IMAGE_NOT_EDITABLE", "Ảnh này không sửa bằng AI được. Hãy vẽ lại ảnh mới.")
        # Pictures made before originals were kept only have the version with the logo.
        original = self.store.image_file(f"{image.generated_image_id}.original")
        source = original or self.file(article_id, image.generated_image_id)[0].read_bytes()
        prompt = brief.edited_picture(self.llm, image.shot, change, branded=original is None)
        return self._edit_picture(prompt, source, _image_mime(source), cancelled)

    def generate_standalone(self, prompt: str) -> dict:
        image, mime, model = self._generate_from_prompt(brief.new_picture(self.llm, prompt))
        return self._save_standalone(image, mime, prompt, model)

    def _save_standalone(self, original: bytes, mime: str, prompt: str, model: str | None) -> dict:
        """Keeps the picture without the logo too: editing starts from it, so the logo is never doubled."""
        branded = self._brand_generated_image(original, mime)
        suffix = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}[mime]
        image_id = uuid4().hex
        folder = self.image_dir / "standalone"
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{image_id}.{suffix}"
        original_path = folder / f"{image_id}.original.{suffix}"
        try:
            original_path.write_bytes(original)
            path.write_bytes(branded)
            self._keep(image_id, None, branded)
            self._keep(f"{image_id}.original", None, original)
            return self.store.add_standalone_image(image_id, prompt, mime, model)
        except Exception:
            path.unlink(missing_ok=True)
            original_path.unlink(missing_ok=True)
            raise

    def edit_standalone(self, image_id: str, prompt: str) -> dict:
        source = self.store.get_standalone_image(image_id)
        if not source:
            raise ApiError(404, "IMAGE_NOT_FOUND", "Không tìm thấy ảnh cần chỉnh sửa")
        source_path, source_mime = self.standalone_file(image_id)
        if source_mime not in ("image/png", "image/jpeg", "image/webp"):
            raise ApiError(400, "IMAGE_EDIT_FORMAT_UNSUPPORTED", "Ảnh cần chỉnh phải là PNG, JPEG hoặc WebP")
        branded = False
        original_path = source_path.with_name(f"{image_id}.original{source_path.suffix}")
        # Pictures made before originals were kept only have the version with the logo.
        if not original_path.is_file():
            original_path = self._restored(f"{image_id}.original", source_path.parent) or source_path
            branded = original_path == source_path
        reference = original_path.read_bytes()
        source_mime = _image_mime(reference) or source_mime
        request = brief.edited_picture(self.llm, source["prompt"], prompt, branded)
        image, mime, model = self._edit_picture(request, reference, source_mime)
        return self._save_standalone(image, mime, prompt, model)

    def _edit_picture(self, prompt: str, reference: bytes, source_mime: str,
                      cancelled: Callable[[], bool] = lambda: False) -> tuple[bytes, str, str | None]:
        provider = self.image_settings.image_provider.lower()
        if provider in ("muse", "muse_worker"):
            image, mime = self._muse(prompt, reference, source_mime, cancelled)
            model = self.image_settings.openrouter_image_model
        elif provider == "gemini":
            image, mime = generate_image(self.image_settings.gemini_api_key,
                                         self.image_settings.gemini_image_model, reference, source_mime,
                                         prompt, self.http)
            model = self.image_settings.gemini_image_model
        elif provider == "muse2api":
            image, mime = generate_muse2api_image(self.image_settings.muse2api_api_key,
                                                   self.image_settings.muse2api_base_url, prompt,
                                                   reference, source_mime, self.http)
            model = "muse2api-edit"
        elif provider == "muapi":
            image, mime = generate_muapi_image(self.image_settings.muapi_api_key,
                                                self.image_settings.muapi_image_model, reference,
                                                source_mime, prompt, self.http)
            model = self.image_settings.muapi_image_model
        elif provider == "openai":
            image, mime = generate_openai_image(self.image_settings.openai_api_key,
                                                 self.image_settings.openai_image_model, reference,
                                                 source_mime, prompt, self.http)
            model = self.image_settings.openai_image_model
        else:
            raise ApiError(500, "IMAGE_PROVIDER_INVALID", "IMAGE_PROVIDER cần là muse, muse_worker, gemini, muapi, openai hoặc muse2api")
        return image, mime, model

    def standalone_file(self, image_id: str) -> tuple[Path, str]:
        record = self.store.get_standalone_image(image_id)
        if not record:
            raise ApiError(404, "IMAGE_NOT_FOUND", "Không tìm thấy ảnh")
        suffix = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}.get(record["mime"])
        if not suffix:
            raise ApiError(404, "IMAGE_NOT_FOUND", "Không tìm thấy ảnh")
        path = self.image_dir / "standalone" / f"{image_id}.{suffix}"
        if path.is_file():
            return path, record["mime"]
        kept = path.with_suffix(".webp")
        if kept.is_file() or self._restored(image_id, path.parent):
            return kept, "image/webp"
        raise ApiError(404, "IMAGE_NOT_FOUND", "Không tìm thấy ảnh")

    def _generate_from_prompt(self, prompt: str,
                              cancelled: Callable[[], bool] = lambda: False) -> tuple[bytes, str, str | None]:
        text_provider = self.image_settings.text_image_provider.lower()
        if text_provider not in ("muse", "muse_worker", "opencode", "muse2api", "hhtech"):
            raise ApiError(500, "IMAGE_PROVIDER_INVALID", "TEXT_IMAGE_PROVIDER cần là muse, muse_worker, opencode, muse2api hoặc hhtech")
        if text_provider in ("muse", "muse_worker"):
            return *self._muse(prompt, cancelled=cancelled), self.image_settings.openrouter_image_model
        selected_source = None
        if text_provider == "hhtech":
            if not self.image_settings.hhtech_image_api_key or not self.image_settings.muse2api_api_key:
                raise ApiError(409, "IMAGE_KEYS_MISSING", "Cần HHTECH_IMAGE_API_KEY và MUSE2API_API_KEY để tạo ảnh ngẫu nhiên")
            selected_source = choice(IMAGE_SOURCES)
        elif text_provider == "muse2api":
            selected_source = "muse2api"
        else:
            selected_source = self.image_settings.opencode_image_model

        try:
            if (text_provider == "hhtech" and selected_source == "muse") or text_provider == "muse2api":
                image, mime = generate_muse2api_image(
                    self.image_settings.muse2api_api_key, self.image_settings.muse2api_base_url,
                    prompt, client=self.http,
                )
            elif text_provider == "hhtech":
                image, mime = generate_hhtech_image(
                    self.image_settings.hhtech_image_api_key, self.image_settings.hhtech_image_base_url,
                    selected_source, prompt, self.http,
                )
            else:
                image, mime = generate_opencode_image(
                    self.image_settings.opencode_image_api_key, self.image_settings.opencode_image_model,
                    prompt, self.http, self.image_settings.opencode_image_base_url,
                )
        except ApiError as error:
            if selected_source and f"model: {selected_source}" not in error.message:
                raise ApiError(error.status, error.code,
                               f"{error.message} (model: {selected_source})") from error
            raise

        model = selected_source
        return image, mime, model

    def publish_to_wordpress(self, article_id: int) -> None:
        article = views.require_article(self.store, article_id)
        images = [ImageIdea.model_validate(image) for image in article["images"]]
        wp_base = (self.image_settings.wp_base_url or self.settings.site_url or "").strip()
        uploaded = 0
        for idx, image in enumerate(images):
            if not image.selected or image.pending:
                continue
            if image.reference_url or image.published_url:
                continue
            if not image.generated_image_id:
                continue
            path, mime = self.file(article_id, image.generated_image_id)
            data = path.read_bytes()
            seo_name = safe_seo_filename(image.filename, f"hupuna-{article_id}-{idx + 1}", mime)
            url = upload_to_wordpress(
                wp_base,
                self.image_settings.wp_username,
                self.image_settings.wp_app_password,
                data,
                mime,
                seo_name,
                image.alt,
                self.http,
            )
            # Saved one by one: a later failure must not make the next run upload this file again.
            self._set_published(article_id, image.generated_image_id, url)
            uploaded += 1
        if not uploaded and not any(img.selected and (img.published_url or img.reference_url) for img in images):
            raise ApiError(400, "NO_IMAGES_TO_PUBLISH", "Chưa có ảnh AI nào được tạo và chọn để tải lên WordPress.")

    def _set_published(self, article_id: int, image_id: str, url: str,
                       width: int | None = None, height: int | None = None) -> None:
        def change(images: list[ImageIdea]) -> list[ImageIdea]:
            for image in images:
                if image.generated_image_id == image_id:
                    image.published_url = url
                    image.published_width = width
                    image.published_height = height
            return images

        self._update_images(article_id, change)

    def _approved_article(self, article_id: int, draft_version_id: int) -> dict:
        article = views.require_article(self.store, article_id)
        if (article["status"] != "approved" or article["draft_version_id"] != draft_version_id
                or article["approved_version_id"] != draft_version_id):
            raise ApiError(409, "NOT_APPROVED", "Bài hoặc phiên bản này chưa được duyệt")
        return article

    def generate(self, article_id: int, index: int, reference_url: str) -> None:
        article = views.require_article(self.store, article_id)
        images = [ImageIdea.model_validate(image) for image in article["images"]]
        if not 0 <= index < len(images):
            raise ApiError(404, "IMAGE_NOT_FOUND", "Không có gợi ý ảnh này")
        provider = self.image_settings.image_provider.lower()
        if provider not in ("muse", "muse_worker", "gemini", "muapi", "openai", "muse2api", "real", "url"):
            raise ApiError(500, "IMAGE_PROVIDER_INVALID", "IMAGE_PROVIDER cần là gemini, muapi, openai hoặc real")
        if provider in ("real", "url"):
            raise ApiError(500, "IMAGE_PROVIDER_INVALID", "Ảnh thật cần dùng endpoint use-real")
        if provider == "gemini" and not self.image_settings.gemini_api_key:
            raise ApiError(409, "GEMINI_NOT_CONFIGURED", "Thiếu GEMINI_API_KEY trong apps/writer/.env")
        if provider == "muapi" and not self.image_settings.muapi_api_key:
            raise ApiError(409, "MUAPI_NOT_CONFIGURED", "Thiếu MUAPI_API_KEY trong apps/writer/.env")
        if provider == "openai" and not self.image_settings.openai_api_key:
            raise ApiError(409, "OPENAI_NOT_CONFIGURED", "Thiếu OPENAI_API_KEY trong apps/writer/.env")
        if provider == "muse2api" and not self.image_settings.muse2api_api_key:
            raise ApiError(409, "MUSE2API_NOT_CONFIGURED", "Thiếu MUSE2API_API_KEY trong images/.env")
        try:
            parsed = urlsplit(reference_url)
            port = parsed.port
        except ValueError:
            raise ApiError(400, "INVALID_REFERENCE", "URL ảnh tham chiếu không hợp lệ") from None
        if (parsed.scheme != "https" or parsed.hostname not in ("hupuna.com", "www.hupuna.com")
                or parsed.username or parsed.password or port):
            raise ApiError(400, "INVALID_REFERENCE", "Chỉ nhận URL ảnh HTTPS trên website Hupuna")
        client = self.http or httpx.Client(timeout=130, follow_redirects=False)
        content = bytearray()
        try:
            with client.stream("GET", reference_url) as response:
                response.raise_for_status()
                mime = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
                if mime not in ("image/png", "image/jpeg"):
                    raise ApiError(400, "INVALID_REFERENCE", "Ảnh tham chiếu phải là PNG hoặc JPEG")
                for chunk in response.iter_bytes():
                    content.extend(chunk)
                    if len(content) > 5_000_000:
                        raise ApiError(400, "IMAGE_TOO_LARGE", "Ảnh tham chiếu phải nhỏ hơn 5 MB")
        except httpx.HTTPError as error:
            raise ApiError(502, "REFERENCE_UNAVAILABLE", "Không đọc được ảnh từ website Hupuna") from error
        finally:
            if self.http is None:
                client.close()
        if not (content.startswith(b"\x89PNG\r\n\x1a\n") if mime == "image/png" else content.startswith(b"\xff\xd8")):
            raise ApiError(400, "INVALID_REFERENCE", "Nội dung URL không phải ảnh PNG hoặc JPEG hợp lệ")
        if provider == "muapi":
            generated, generated_mime = generate_muapi_image(
                self.image_settings.muapi_api_key, self.image_settings.muapi_image_model,
                bytes(content), mime, images[index].shot, self.http,
            )
        elif provider == "openai":
            generated, generated_mime = generate_openai_image(
                self.image_settings.openai_api_key, self.image_settings.openai_image_model,
                bytes(content), mime, images[index].shot, self.http,
            )
        elif provider in ("muse", "muse_worker", "muse2api"):
            prompt = (
                "Create a realistic product marketing image using the attached real Hupuna product photo. "
                "Preserve its shape, color, texture, printed text and logo. Change the background "
                "and lighting to fit this scene: " + images[index].shot
            )
            generated, generated_mime = self._muse(prompt, bytes(content), mime) if provider != "muse2api" else (
                generate_muse2api_image(self.image_settings.muse2api_api_key, self.image_settings.muse2api_base_url,
                                        prompt, bytes(content), mime, self.http))
        else:
            generated, generated_mime = generate_image(
                self.image_settings.gemini_api_key, self.image_settings.gemini_image_model,
                bytes(content), mime, images[index].shot, self.http,
            )
        if not generated or len(generated) > 10_000_000:
            raise ApiError(502, "IMAGE_GENERATION_FAILED", "Nhà cung cấp trả ảnh trống hoặc quá lớn")
        generated = self._brand_generated_image(generated, generated_mime)
        image_id = uuid4().hex
        folder = self.image_dir / str(article_id)
        folder.mkdir(parents=True, exist_ok=True)
        suffix = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}[generated_mime]
        (folder / f"{image_id}.{suffix}").write_bytes(generated)
        self._keep(image_id, article_id, generated)
        self._set_image(article_id, index, images[index].shot, generated_image_id=image_id, generated_model=None,
                        reference_url=reference_url, published_url=None, credit=None, pending=True)

    @staticmethod
    def _validate_reference(client: httpx.Client, reference_url: str) -> None:
        try:
            with client.stream("GET", reference_url) as response:
                if response.status_code in (401, 403):
                    raise ApiError(502, "REFERENCE_REFUSED", "Website Hupuna từ chối cho tool đọc ảnh này")
                response.raise_for_status()
                mime = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
                if mime not in ("image/png", "image/jpeg", "image/webp"):
                    raise ApiError(400, "INVALID_REFERENCE", "Ảnh phải là PNG, JPEG hoặc WebP")
                size = 0
                signature = bytearray()
                for chunk in response.iter_bytes():
                    if len(signature) < 12:
                        signature.extend(chunk[:12 - len(signature)])
                    size += len(chunk)
                    if size > 5_000_000:
                        raise ApiError(400, "IMAGE_TOO_LARGE", "Ảnh tham chiếu phải nhỏ hơn 5 MB")
                valid = {
                    "image/png": signature.startswith(b"\x89PNG\r\n\x1a\n"),
                    "image/jpeg": signature.startswith(b"\xff\xd8"),
                    "image/webp": signature[:4] == b"RIFF" and signature[8:12] == b"WEBP",
                }[mime]
                if not valid:
                    raise ApiError(400, "INVALID_REFERENCE", "Nội dung URL không phải ảnh hợp lệ")
        except httpx.HTTPError as error:
            raise ApiError(502, "REFERENCE_UNAVAILABLE", "Không đọc được ảnh từ website Hupuna") from error

    def file(self, article_id: int, image_id: str) -> tuple[Path, str]:
        article = views.require_article(self.store, article_id)
        image = next((i for picture in article["images"] for i in (picture, *(picture.get("versions") or []))
                      if i.get("generatedImageId") == image_id), None)
        if image is None:
            raise ApiError(404, "IMAGE_NOT_FOUND", "Không có ảnh này trong bài")
        if len(image_id) != 32 or any(char not in "0123456789abcdef" for char in image_id):
            raise ApiError(404, "IMAGE_NOT_FOUND", "Không có ảnh này trong bài")
        folder = self.image_dir / str(article_id)
        for suffix, mime in (("png", "image/png"), ("jpg", "image/jpeg"), ("webp", "image/webp")):
            path = folder / f"{image_id}.{suffix}"
            if path.is_file():
                return path, mime
        # The server's disk is emptied at every deploy; a licensed picture can be fetched again.
        if image.get("credit"):
            _, data = fetch_free_image(self.be, image["credit"]["id"])
            return self._write_free(article_id, image_id, data), "image/webp"
        restored = self._restored(image_id, folder)
        if restored:
            return restored, "image/webp"
        raise ApiError(404, "IMAGE_NOT_FOUND", "File ảnh không còn trên máy writer")

    def inline_data(self, article_id: int, image_id: str) -> str:
        path, mime = self.file(article_id, image_id)
        import base64
        return f"data:{mime};base64,{base64.b64encode(path.read_bytes()).decode('ascii')}"
