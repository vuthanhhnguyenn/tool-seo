import base64
from io import BytesIO
from types import SimpleNamespace

import httpx
import mongomock
import pytest
from PIL import Image

from writer.be_client import BeError
from writer.errors import ApiError
from writer.export_service import _figure_html, to_html
from writer.images import service as image_module
from writer.store import Store

SITE_IMAGE = "https://hupuna.com/wp-content/uploads/hop.webp"


def _picture(fmt="JPEG", size=(2400, 1200)) -> bytes:
    out = BytesIO()
    Image.new("RGB", size, "white").save(out, format=fmt)
    return out.getvalue()


CREDIT = {"id": "commons:1", "title": "Box", "creator": "An", "license": "CC BY 4.0",
          "licenseUrl": "https://creativecommons.org/licenses/by/4.0/", "sourceUrl": "https://example.org/1"}


@pytest.fixture
def service(tmp_path):
    def make(handler=None, listed=False, refuse=None):
        def free_image(image_id):
            if refuse:
                raise BeError(refuse, 400)
            return {"credit": CREDIT, "data": base64.b64encode(_picture()).decode()}

        service = image_module.ImageService.__new__(image_module.ImageService)
        service.store = Store(mongomock.MongoClient().db)
        service.store.articles.insert_one({"_id": 7, "draft_version_id": 3, "images": [
            {"shot": "A", "alt": "a"}, {"shot": "B", "alt": "b"}]})
        service.image_dir = tmp_path
        service.http = httpx.Client(transport=httpx.MockTransport(handler or (lambda request: httpx.Response(404))))
        service.be = SimpleNamespace(site_image_listed=lambda url: listed, free_image=free_image)
        return service
    return make


def test_uploaded_picture_points_to_the_website_until_it_is_replaced(service):
    images = service()
    images.use_free_image(7, 1, "commons:1")
    kept = _images(images)[1]["generatedImageId"]
    images.mark_published(7, kept, SITE_IMAGE, 1200, 800)
    published = _images(images)[1] | {"sectionIndex": -1}
    assert published["publishedUrl"] == SITE_IMAGE
    assert 'width="800" height="533"' in _figure_html(published)
    assert "publishedUrl" not in _images(images)[0]
    with pytest.raises(ApiError, match="Chỉ nhận URL"):
        images.mark_published(7, kept, "https://example.org/a.webp", 1200, 800)
    images.use_free_image(7, 1, "commons:1")
    assert "publishedUrl" not in _images(images)[1]
    with pytest.raises(ApiError, match="đã được thay"):
        images.mark_published(7, kept, SITE_IMAGE, 1200, 800)


def _images(service):
    return service.store.articles.find_one({"_id": 7})["images"]


@pytest.fixture(autouse=True)
def _plain_article(monkeypatch):
    monkeypatch.setattr(image_module.views, "require_article", lambda store, id: store.articles.find_one({"_id": id}))


def test_licensed_image_is_saved_with_its_credit_and_comes_back_after_the_disk_is_emptied(service):
    images = service()
    images.use_free_image(7, 1, "commons:1")
    saved = _images(images)[1]
    assert "credit" not in _images(images)[0]
    assert saved["credit"]["license"] == "CC BY 4.0" and saved["credit"]["sourceUrl"] == "https://example.org/1"
    path, mime = images.file(7, saved["generatedImageId"])
    with Image.open(path) as picture:
        assert mime == "image/webp" and picture.size == (1600, 800)
    path.unlink()
    assert images.file(7, saved["generatedImageId"])[0].is_file()


def test_refusal_of_the_library_reaches_the_person(service):
    images = service(refuse="Giấy phép không cho dùng")
    with pytest.raises(ApiError) as error:
        images.use_free_image(7, 0, "commons:1")
    assert error.value.message == "Giấy phép không cho dùng" and "credit" not in _images(images)[0]


def test_ai_image_waits_for_a_person_before_it_goes_into_the_article(service):
    images = service()
    assert images.store.set_generated_image(7, 0, 3, "A", "a" * 32, None)
    assert _images(images)[0]["pending"] is True
    images.select(7, 0, True)
    assert "pending" not in _images(images)[0]


def test_website_image_replaces_a_licensed_one_and_drops_its_credit(service):
    images = service()
    images.use_free_image(7, 0, "commons:1")
    images.http = httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(
        200, content=_picture("WEBP"), headers={"content-type": "image/webp"})))
    images.use_real_image(7, 0, SITE_IMAGE)
    saved = _images(images)[0]
    assert saved["referenceUrl"] == SITE_IMAGE and "credit" not in saved and "generatedImageId" not in saved


def test_website_that_refuses_the_file_needs_to_have_listed_it(service):
    refuse = lambda request: httpx.Response(403)
    with pytest.raises(ApiError) as error:
        service(refuse).use_real_image(7, 0, SITE_IMAGE)
    assert error.value.code == "REFERENCE_REFUSED"
    images = service(refuse, listed=True)
    images.use_real_image(7, 0, SITE_IMAGE)
    assert _images(images)[0]["referenceUrl"] == SITE_IMAGE


def test_export_shows_the_credit_under_the_image():
    draft = {"intro": "Mở bài.", "sections": [{"level": 2, "heading": "Mục", "text": "Chữ."}]}
    html, _ = to_html(draft, [], images=[{
        "alt": "Hộp", "sectionIndex": 0, "publishedUrl": "https://hupuna.com/a.jpg",
        "credit": {"title": "Box", "creator": "An <b>", "license": "CC BY 4.0",
                   "licenseUrl": "https://creativecommons.org/licenses/by/4.0/", "sourceUrl": "javascript:x"}}])
    assert "Hộp (Ảnh: An &lt;b&gt;, <a href=\"https://creativecommons.org/licenses/by/4.0/\"" in html
