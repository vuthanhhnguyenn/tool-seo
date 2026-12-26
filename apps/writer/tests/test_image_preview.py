from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from threading import Barrier
from types import SimpleNamespace

import mongomock
import pytest
from PIL import Image

from writer.errors import ApiError
from writer.images import service as image_module
from writer.models import ImageIdea
from writer.store import Store


def _png(color: str = "white") -> bytes:
    out = BytesIO()
    Image.new("RGB", (200, 150), color).save(out, format="PNG")
    return out.getvalue()


PNG = _png()


@pytest.mark.parametrize("provider", ["muse2api", "hhtech"])
def test_suggested_image_can_generate_before_approval(monkeypatch, tmp_path, provider):
    article = {"draft_version_id": 3, "status": "draft", "images": [
        {"shot": "A cardboard box on a table", "alt": "Thùng carton trên bàn"},
    ]}
    monkeypatch.setattr(image_module.views, "require_article", lambda store, article_id: article)
    monkeypatch.setattr(image_module, "generate_muse2api_image", lambda *args, **kwargs: (PNG, "image/png"))
    monkeypatch.setattr(image_module, "generate_hhtech_image", lambda *args, **kwargs: (PNG, "image/png"))
    saved = []
    service = image_module.ImageService.__new__(image_module.ImageService)
    service.store = SimpleNamespace(save_image_file=lambda *args: None, set_generated_image=lambda *args, **kwargs: saved.append(args) or True)
    service.image_settings = SimpleNamespace(text_image_provider=provider, muse2api_api_key="key",
                                             muse2api_base_url="http://localhost:18610/v1",
                                             hhtech_image_api_key="key", hhtech_image_base_url="https://hhtechapi.com/v1",
                                             hhtech_image_model="gpt-image-2")
    service.http = None
    service.image_dir = tmp_path
    service.generate_text(7, 0, 3)

    assert saved[0][4]
    assert (tmp_path / "7" / f"{saved[0][4]}.png").exists()


def test_suggested_image_rejects_stale_draft(monkeypatch):
    monkeypatch.setattr(image_module.views, "require_article", lambda store, article_id: {
        "draft_version_id": 4, "images": [{"shot": "A box", "alt": "Thùng carton"}],
    })
    service = image_module.ImageService.__new__(image_module.ImageService)
    service.store = object()
    with pytest.raises(ApiError) as error:
        service.generate_text(7, 0, 3)
    assert error.value.code == "IMAGE_CHANGED"


@pytest.mark.parametrize("source", image_module.IMAGE_SOURCES)
def test_one_random_source_creates_one_image_per_idea(monkeypatch, tmp_path, source):
    article = {"draft_version_id": 3, "images": [{"shot": "A box", "alt": "Thùng carton"}]}
    monkeypatch.setattr(image_module.views, "require_article", lambda store, article_id: article)
    monkeypatch.setattr(image_module, "choice", lambda sources: source)
    calls = []

    def hhtech(key, base_url, model, prompt, client):
        calls.append(model)
        assert "A box" in prompt
        assert "photorealistic commercial photograph" in prompt
        assert "Do not invent Hupuna branding" in prompt
        return PNG, "image/png"

    def muse(key, base_url, prompt, client):
        calls.append("muse")
        assert "A box" in prompt
        assert "photorealistic commercial photograph" in prompt
        assert "Do not invent Hupuna branding" in prompt
        return PNG, "image/png"

    monkeypatch.setattr(image_module, "generate_hhtech_image", hhtech)
    monkeypatch.setattr(image_module, "generate_muse2api_image", muse)
    service = image_module.ImageService.__new__(image_module.ImageService)
    service.store = SimpleNamespace(save_image_file=lambda *args: None, set_generated_image=lambda *args, **kwargs: saved.append(args) or True)
    service.image_settings = SimpleNamespace(text_image_provider="hhtech", hhtech_image_api_key="hh-key",
                                             hhtech_image_base_url="https://hhtechapi.com/v1",
                                             muse2api_api_key="muse-key", muse2api_base_url="http://localhost:18610/v1")
    service.http = None
    service.image_dir = tmp_path
    saved = []
    service.generate_text(7, 0, 3)

    assert calls == [source]
    assert saved[0][5] == source
    assert saved[0][4]
    assert (tmp_path / "7" / f"{saved[0][4]}.png").exists()


def test_parallel_image_jobs_keep_both_results(monkeypatch, tmp_path):
    store = Store(mongomock.MongoClient().db)
    article_id = store.create_article({"focus_keyword": "hộp", "draft_version_id": 3, "images": [
        {"shot": "A", "alt": "Ảnh A"}, {"shot": "B", "alt": "Ảnh B"},
    ]}, "u")
    barrier = Barrier(2)
    monkeypatch.setattr(image_module, "choice", lambda sources: "gpt-image-2")

    def generate(*args):
        barrier.wait(timeout=3)
        return PNG, "image/png"

    monkeypatch.setattr(image_module, "generate_hhtech_image", generate)
    service = image_module.ImageService.__new__(image_module.ImageService)
    service.store = store
    service.image_settings = SimpleNamespace(text_image_provider="hhtech", hhtech_image_api_key="key",
                                             hhtech_image_base_url="https://hhtechapi.com/v1", muse2api_api_key="key")
    service.http = None
    service.image_dir = tmp_path

    with ThreadPoolExecutor(max_workers=2) as executor:
        jobs = [executor.submit(service.generate_text, article_id, index, 3) for index in range(2)]
        for job in jobs:
            job.result()

    images = store.get_article(article_id)["images"]
    assert len({image["generatedImageId"] for image in images}) == 2
    assert all((tmp_path / str(article_id) / f"{image['generatedImageId']}.png").exists() for image in images)


def _service(tmp_path, images, sections=2, **settings):
    store = Store(mongomock.MongoClient().db)
    article_id = store.create_article({"focus_keyword": "hộp", "images": images}, "u")
    version = store.add_version(article_id, "draft", {"draft": {"sections": [{"heading": str(i)} for i in range(sections)]}}, None, "ai", "", "u")
    store.update_article(article_id, draft_version_id=version)
    service = image_module.ImageService.__new__(image_module.ImageService)
    service.store = store
    service.settings = SimpleNamespace(site_url="")
    service.image_settings = SimpleNamespace(**settings)
    service.http = None
    service.image_dir = tmp_path
    return service, article_id, version


def test_edit_keeps_an_image_generated_between_read_and_write(tmp_path, monkeypatch):
    service, article_id, version = _service(tmp_path, [{"shot": "A", "alt": "a"}, {"shot": "B", "alt": "b"}])
    store, real, raced = service.store, service.store.replace_images, []

    def replace(*args):
        if not raced:
            raced.append(1)
            assert store.set_generated_image(article_id, 1, version, "B", "f" * 32, None)
        return real(*args)

    monkeypatch.setattr(store, "replace_images", replace)
    service.edit_meta(article_id, 0, {"alt": "alt mới"})
    images = store.get_article(article_id)["images"]
    assert images[0]["alt"] == "alt mới"
    assert images[1]["generatedImageId"] == "f" * 32


def test_a_stale_list_from_the_client_cannot_drop_or_set_a_generated_image(tmp_path):
    service, article_id, _ = _service(tmp_path, [{"shot": "A", "alt": "a", "generatedImageId": "f" * 32}, {"shot": "B", "alt": "b"}])
    service.replace(article_id, [ImageIdea(shot="A", alt="sửa"), ImageIdea(shot="B", alt="b", generated_image_id="e" * 32)])
    images = service.store.get_article(article_id)["images"]
    assert images[0]["alt"] == "sửa" and images[0]["generatedImageId"] == "f" * 32
    assert "generatedImageId" not in images[1]


def test_images_stay_editable_when_the_article_lost_a_section(tmp_path):
    service, article_id, _ = _service(tmp_path, [
        {"shot": "A", "alt": "a", "sectionIndex": 0, "placement": "top"},
        {"shot": "B", "alt": "b", "sectionIndex": 5, "placement": "top"},
    ])
    service.select(article_id, 0, False)
    service.edit_meta(article_id, 0, {"alt": "mới"})
    images = service.store.get_article(article_id)["images"]
    assert images[0]["alt"] == "mới" and images[0]["sectionIndex"] == 0
    assert "sectionIndex" not in images[1] and "placement" not in images[1]
    with pytest.raises(ApiError):
        service.edit_meta(article_id, 0, {"section_index": 5})


def test_a_new_cover_replaces_the_old_one(tmp_path):
    service, article_id, _ = _service(tmp_path, [{"shot": "A", "alt": "a", "sectionIndex": -1}, {"shot": "B", "alt": "b"}])
    service.edit_meta(article_id, 1, {"section_index": -1, "placement": None})
    images = service.store.get_article(article_id)["images"]
    assert "sectionIndex" not in images[0] and images[1]["sectionIndex"] == -1


def test_editing_a_library_image_starts_from_the_picture_without_logo(tmp_path, monkeypatch):
    service, _, _ = _service(tmp_path, [], text_image_provider="muse2api", image_provider="muse2api",
                             muse2api_api_key="key", muse2api_base_url="http://localhost/v1")
    references = []

    def generate(key, base_url, prompt, reference=None, mime=None, client=None):
        references.append(reference)
        return (_png("red") if reference else PNG), "image/png"

    monkeypatch.setattr(image_module, "generate_muse2api_image", generate)
    first = service.generate_standalone("hộp carton")
    second = service.edit_standalone(first["id"], "đổi nền")
    service.edit_standalone(second["id"], "sáng hơn")
    assert references == [None, PNG, _png("red")]
    assert service.standalone_file(first["id"])[0].read_bytes() != PNG


def test_failed_wordpress_upload_keeps_the_urls_already_uploaded(tmp_path, monkeypatch):
    ids = ["a" * 32, "b" * 32]
    service, article_id, _ = _service(
        tmp_path, [{"shot": x, "alt": x, "generatedImageId": x} for x in ids],
        wp_base_url="https://hupuna.com", wp_username="u", wp_app_password="p")
    folder = tmp_path / str(article_id)
    folder.mkdir()
    for x in ids:
        (folder / f"{x}.png").write_bytes(PNG)
    sent, broken = [], [True]

    def upload(base, user, password, data, mime, name, alt, http):
        if alt == ids[1] and broken:
            broken.clear()
            raise ApiError(502, "WP_UPLOAD_FAILED", "lỗi")
        sent.append(alt)
        return f"https://hupuna.com/{alt}.png"

    monkeypatch.setattr(image_module, "upload_to_wordpress", upload)
    with pytest.raises(ApiError):
        service.publish_to_wordpress(article_id)
    service.publish_to_wordpress(article_id)
    assert sent == ids
    assert all(image["publishedUrl"] for image in service.store.get_article(article_id)["images"])
