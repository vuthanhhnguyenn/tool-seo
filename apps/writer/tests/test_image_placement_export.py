import httpx
import pytest

from writer.errors import ApiError
from writer.export_service import to_html
from writer.images.config import ImageSettings
from writer.images.service import ImageService
from writer.images.wordpress import safe_seo_filename, upload_to_wordpress


def test_to_html_inserts_images_at_top_and_bottom_and_skips_cover_and_unselected():
    draft = {
        "intro": "Mở bài về màng PE.",
        "sections": [
            {"level": 2, "heading": "Màng PE là gì?", "text": "Nội dung mục 1."},
            {"level": 2, "heading": "Khổ rộng và lõi", "text": "Nội dung mục 2."},
        ],
    }
    images = [
        {
            "shot": "Ảnh đại diện",
            "alt": "Màng PE Hupuna",
            "sectionIndex": -1,
            "publishedUrl": "https://hupuna.com/wp-content/uploads/cover.jpg",
            "selected": True,
        },
        {
            "shot": "Ảnh đầu mục 1",
            "alt": "Cuộn màng PE trắng và đen",
            "sectionIndex": 0,
            "placement": "top",
            "publishedUrl": "https://hupuna.com/wp-content/uploads/mang-pe-1.jpg",
            "selected": True,
        },
        {
            "shot": "Ảnh cuối mục 2",
            "alt": "So sánh lõi phi 52 và 76",
            "sectionIndex": 1,
            "placement": "bottom",
            "referenceUrl": "https://hupuna.com/wp-content/uploads/mang-pe-2.jpg",
            "selected": True,
        },
        {
            "shot": "Ảnh bị bỏ chọn",
            "alt": "Không được chèn",
            "sectionIndex": 1,
            "placement": "top",
            "publishedUrl": "https://hupuna.com/wp-content/uploads/skipped.jpg",
            "selected": False,
        },
    ]

    html, _ = to_html(draft, [], images=images)

    assert html.index("<p>Mở bài về màng PE.</p>") < html.index("cover.jpg") < html.index("<h2>Màng PE là gì?</h2>")
    assert "skipped.jpg" not in html
    assert html.index("<h2>Màng PE là gì?</h2>") < html.index("mang-pe-1.jpg") < html.index("<p>Nội dung mục 1.</p>")
    assert html.index("<p>Nội dung mục 2.</p>") < html.index("mang-pe-2.jpg")
    assert 'text-align:center' in html
    assert '<em>Cuộn màng PE trắng và đen</em></figcaption>' in html


def test_safe_seo_filename_normalizes_vietnamese():
    assert safe_seo_filename("Màng PE khổ 50cm.png", "fallback", "image/jpeg") == "mang-pe-kho-50cm.jpg"
    assert safe_seo_filename(None, "hupuna-1", "image/png") == "hupuna-1.png"


def test_upload_to_wordpress_sends_media_and_sets_alt():
    calls: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((request.method, str(request.url)))
        if str(request.url).endswith("/wp-json/wp/v2/media"):
            assert request.headers["content-disposition"] == 'attachment; filename="mang-pe.jpg"'
            assert request.headers["content-type"] == "image/jpeg"
            return httpx.Response(201, json={"id": 99, "source_url": "https://hupuna.com/wp-content/uploads/mang-pe.jpg"})
        if str(request.url).endswith("/wp-json/wp/v2/media/99"):
            return httpx.Response(200, json={"id": 99, "alt_text": "Màng PE"})
        raise AssertionError(f"Unexpected URL {request.url}")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        url = upload_to_wordpress(
            "https://hupuna.com",
            "editor",
            "xxxx yyyy",
            b"\xff\xd8\xff\xe0test",
            "image/jpeg",
            "mang-pe.jpg",
            "Màng PE",
            http=client,
        )

    assert url == "https://hupuna.com/wp-content/uploads/mang-pe.jpg"
    assert calls == [
        ("POST", "https://hupuna.com/wp-json/wp/v2/media"),
        ("POST", "https://hupuna.com/wp-json/wp/v2/media/99"),
    ]


def test_upload_to_wordpress_requires_credentials():
    with pytest.raises(ApiError) as exc:
        upload_to_wordpress("https://hupuna.com", "", "", b"\xff\xd8", "image/jpeg", "a.jpg", "alt")
    assert exc.value.code == "WP_NOT_CONFIGURED"


def test_publish_to_wordpress_is_idempotent(monkeypatch, settings, tmp_path):
    from writer.images import service as image_module

    article_id = 42
    img_id = "a" * 32
    folder = tmp_path / str(article_id)
    folder.mkdir(parents=True)
    (folder / f"{img_id}.jpg").write_bytes(b"\xff\xd8\xff\xe0fake")
    article = {
        "id": article_id,
        "images": [
            {
                "shot": "Cuộn màng PE",
                "alt": "Cuộn màng PE trắng",
                "filename": "cuon-mang-pe.jpg",
                "sectionIndex": 0,
                "placement": "top",
                "generatedImageId": img_id,
                "selected": True,
            }
        ],
    }
    monkeypatch.setattr(image_module.views, "require_article", lambda store, aid: article)

    uploads = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal uploads
        if str(request.url).endswith("/wp-json/wp/v2/media"):
            uploads += 1
            return httpx.Response(201, json={"id": 10, "source_url": "https://hupuna.com/wp-content/uploads/cuon-mang-pe.jpg"})
        return httpx.Response(200, json={"id": 10})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        svc = ImageService.__new__(ImageService)
        svc.store = object()
        svc.settings = settings
        svc.image_settings = ImageSettings(wp_base_url="https://hupuna.com", wp_username="seo", wp_app_password="secret")
        svc.http = client
        svc.image_dir = tmp_path
        svc.save = lambda aid, imgs: article.__setitem__("images", [i.model_dump(by_alias=True, exclude_none=True) for i in imgs])
        svc.publish_to_wordpress(article_id)
        svc.publish_to_wordpress(article_id)

    assert uploads == 1
    assert article["images"][0]["publishedUrl"] == "https://hupuna.com/wp-content/uploads/cuon-mang-pe.jpg"


def test_upload_real_image_accepts_json_base64(client, settings, monkeypatch, tmp_path):
    import base64
    from writer.images import service as image_module

    article = {
        "id": 1,
        "pageType": "blog",
        "focusKeyword": "màng pe",
        "secondary": [],
        "groupId": 1,
        "intent": "informational",
        "intents": ["informational"],
        "style": {"tone": "tu_van"},
        "status": "draft",
        "outline_version_id": None,
        "draft_version_id": None,
        "approved_version_id": None,
        "skips": [],
        "images": [{"shot": "Cuộn màng PE", "alt": "Cuộn màng PE", "sectionIndex": -1, "selected": True}],
        "similarTitles": [],
        "createdAt": "2026-12-16T00:00:00Z",
        "updatedAt": "2026-12-16T00:00:00Z",
    }
    saved_images: list[dict] = []
    monkeypatch.setattr(image_module.views, "require_article", lambda store, aid: article)
    monkeypatch.setattr(image_module.ImageService, "image_dir", tmp_path)
    monkeypatch.setattr(
        image_module.ImageService,
        "save",
        lambda self, aid, imgs: saved_images.extend(i.model_dump(by_alias=True, exclude_none=True) for i in imgs),
    )
    monkeypatch.setattr("writer.images.routes.views.detail", lambda store, aid: {
        "id": 1,
        "pageType": "blog",
        "focusKeyword": "màng pe",
        "secondaryKeywords": [],
        "questions": [],
        "groupId": 1,
        "intent": "informational",
        "intents": ["informational"],
        "intentLayout": "blocks",
        "notes": "",
        "style": {"tone": "tu_van"},
        "status": "draft",
        "outlineVersionId": None,
        "draftVersionId": None,
        "approvedVersionId": None,
        "outline": None,
        "outlineReport": None,
        "draft": None,
        "draftReport": None,
        "skips": [],
        "images": saved_images,
        "similarTitles": [],
        "createdAt": "2026-12-16T00:00:00Z",
        "updatedAt": "2026-12-16T00:00:00Z",
    })

    png_bytes = b"\x89PNG\r\n\x1a\nfake-png-content"
    res = client.post(
        "/writing/articles/1/images/0/upload-real",
        headers={"x-internal-key": settings.api_key},
        json={"contentType": "image/png", "dataBase64": base64.b64encode(png_bytes).decode("ascii")},
    )
    assert res.status_code == 200
    assert len(saved_images) == 1
    img_id = saved_images[0]["generatedImageId"]
    assert (tmp_path / "1" / f"{img_id}.png").read_bytes() == png_bytes
