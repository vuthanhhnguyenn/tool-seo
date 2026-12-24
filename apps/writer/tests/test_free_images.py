from io import BytesIO
from types import SimpleNamespace

import httpx
import mongomock
import pytest
from PIL import Image

from writer.errors import ApiError
from writer.export_service import to_html
from writer.images import service as image_module
from writer.store import Store

ID = "3f2b8d1e-7c4a-4b6d-9e21-5a0c8f7b6d43"
SITE_IMAGE = "https://hupuna.com/wp-content/uploads/hop.webp"


def _picture(fmt="JPEG", size=(2400, 1200)) -> bytes:
    out = BytesIO()
    Image.new("RGB", size, "white").save(out, format=fmt)
    return out.getvalue()


def _openverse(licence="by"):
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "api.openverse.org"
        if request.url.path.endswith("/thumb/"):
            return httpx.Response(200, content=_picture(), headers={"content-type": "image/jpeg"})
        return httpx.Response(200, json={
            "id": ID, "title": "Box", "creator": "An <b>", "license": licence, "license_version": "4.0",
            "license_url": "https://creativecommons.org/licenses/by/4.0/", "foreign_landing_url": "https://example.org/1"})
    return handler


@pytest.fixture
def service(tmp_path):
    def make(handler, listed=False):
        service = image_module.ImageService.__new__(image_module.ImageService)
        service.store = Store(mongomock.MongoClient().db)
        service.store.articles.insert_one({"_id": 7, "images": [{"shot": "A", "alt": "a"}, {"shot": "B", "alt": "b"}]})
        service.image_dir = tmp_path
        service.http = httpx.Client(transport=httpx.MockTransport(handler))
        service.be = SimpleNamespace(site_image_listed=lambda url: listed)
        return service
    return make


def _images(service):
    return service.store.articles.find_one({"_id": 7})["images"]


@pytest.fixture(autouse=True)
def _plain_article(monkeypatch):
    monkeypatch.setattr(image_module.views, "require_article", lambda store, id: store.articles.find_one({"_id": id}))


def test_licensed_image_is_saved_with_its_credit_and_comes_back_after_the_disk_is_emptied(service):
    images = service(_openverse())
    images.use_free_image(7, 1, ID)
    saved = _images(images)[1]
    assert "credit" not in _images(images)[0]
    assert saved["credit"]["license"] == "CC BY 4.0" and saved["credit"]["sourceUrl"] == "https://example.org/1"
    path, mime = images.file(7, saved["generatedImageId"])
    with Image.open(path) as picture:
        assert mime == "image/webp" and picture.size == (1600, 800)
    path.unlink()
    assert images.file(7, saved["generatedImageId"])[0].is_file()


@pytest.mark.parametrize("licence", ["by-nc", "by-nd", None])
def test_image_a_shop_may_not_use_is_refused(service, licence):
    images = service(_openverse(licence))
    with pytest.raises(ApiError) as error:
        images.use_free_image(7, 0, ID)
    assert error.value.code == "LICENSE_NOT_ALLOWED" and "credit" not in _images(images)[0]


def test_website_image_replaces_a_licensed_one_and_drops_its_credit(service):
    images = service(_openverse())
    images.use_free_image(7, 0, ID)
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
