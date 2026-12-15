from types import SimpleNamespace

import pytest

from writer.errors import ApiError
from writer.images import service as image_module


@pytest.mark.parametrize("provider", ["muse2api", "hhtech"])
def test_suggested_image_can_generate_before_approval(monkeypatch, tmp_path, provider):
    article = {"draft_version_id": 3, "status": "draft", "images": [
        {"shot": "A cardboard box on a table", "alt": "Thùng carton trên bàn"},
    ]}
    monkeypatch.setattr(image_module.views, "require_article", lambda store, article_id: article)
    monkeypatch.setattr(image_module, "generate_muse2api_image", lambda *args, **kwargs: (b"\x89PNG\r\n\x1a\nimage", "image/png"))
    monkeypatch.setattr(image_module, "generate_hhtech_image", lambda *args, **kwargs: (b"\x89PNG\r\n\x1a\nimage", "image/png"))
    saved = []
    service = image_module.ImageService.__new__(image_module.ImageService)
    service.store = object()
    service.image_settings = SimpleNamespace(text_image_provider=provider, muse2api_api_key="key",
                                             muse2api_base_url="http://localhost:18610/v1",
                                             hhtech_image_api_key="key", hhtech_image_base_url="https://hhtechapi.com/v1",
                                             hhtech_image_model="gpt-image-2")
    service.http = None
    service.image_dir = tmp_path
    service.save = lambda article_id, images: saved.extend(images)

    service.generate_text(7, 0, 3)

    assert saved[0].generated_image_id
    assert (tmp_path / "7" / f"{saved[0].generated_image_id}.png").exists()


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
        return b"\x89PNG\r\n\x1a\nimage", "image/png"

    def muse(key, base_url, prompt, client):
        calls.append("muse")
        return b"\x89PNG\r\n\x1a\nimage", "image/png"

    monkeypatch.setattr(image_module, "generate_hhtech_image", hhtech)
    monkeypatch.setattr(image_module, "generate_muse2api_image", muse)
    service = image_module.ImageService.__new__(image_module.ImageService)
    service.store = object()
    service.image_settings = SimpleNamespace(text_image_provider="hhtech", hhtech_image_api_key="hh-key",
                                             hhtech_image_base_url="https://hhtechapi.com/v1",
                                             muse2api_api_key="muse-key", muse2api_base_url="http://localhost:18610/v1")
    service.http = None
    service.image_dir = tmp_path
    saved = []
    service.save = lambda article_id, images: saved.extend(images)

    service.generate_text(7, 0, 3)

    assert calls == [source]
    assert saved[0].generated_model == source
    assert saved[0].generated_image_id
    assert (tmp_path / "7" / f"{saved[0].generated_image_id}.png").exists()
