"""Đổi từ khóa chính của bài đã lập dàn ý hoặc đã viết, ví dụ khi gõ sai chính tả: đổi luôn trong dàn ý, bài và alt ảnh."""

import re
from typing import Any

from writer import views
from writer.edit_service import EditService
from writer.errors import ApiError
from writer.links import _bare
from writer.models import DraftDoc, OutlineDoc
from writer.outline_service import OutlineService


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", _bare(text)).strip("-")


def swap(value: Any, old: str, new: str) -> Any:
    """Thay cả cụm trong mọi chuỗi, giữ chữ hoa đầu câu; slug có cụm cũ cũng được đổi."""
    if isinstance(value, dict):
        return {k: swap(v, _slug(old), _slug(new)) if k == "slug" else swap(v, old, new) for k, v in value.items()}
    if isinstance(value, list):
        return [swap(v, old, new) for v in value]
    if not isinstance(value, str) or not old:
        return value

    def put(match: re.Match) -> str:
        return new[:1].upper() + new[1:] if match.group()[:1].isupper() else new[:1].lower() + new[1:]

    words = r"\s+".join(map(re.escape, old.split()))
    return re.sub(rf"(?<!\w){words}(?!\w)", put, value, flags=re.IGNORECASE)


def rename_keyword(outlines: OutlineService, edits: EditService, article_id: int, keyword: str, user: str) -> None:
    store = outlines.store
    article = views.require_article(store, article_id)
    old = article["focus_keyword"]
    if keyword == old:
        return
    if article.get("variant_group_id"):
        raise ApiError(409, "IN_GROUP", "Bài này thuộc nhóm nhiều bản chung một từ khóa nên không đổi riêng được")
    before = {key: article[key] for key in ("focus_keyword", "secondary", "images")}
    secondary = [k for k in article["secondary"] if k.casefold() != keyword.casefold()]
    images = [{**image, "alt": swap(image.get("alt") or "", old, keyword)} for image in article["images"]]
    store.update_article(article_id, focus_keyword=keyword, secondary=secondary, images=images)
    try:
        if outline := views.version_of(store, article["outline_version_id"]):
            content = outline["content"]
            outlines.save(article_id, OutlineDoc.model_validate(
                {**content, "outline": swap(content["outline"], old, keyword) | {"focusKeyword": keyword}}), user)
        if draft := views.version_of(store, article["draft_version_id"]):
            content = draft["content"]
            edits.save(article_id, DraftDoc.model_validate({
                **content, "faq": swap(content["faq"], old, keyword),
                "draft": swap(content["draft"], old, keyword) | {"focusKeyword": keyword}}), user)
    except Exception:
        # Bài phải còn nguyên một từ khóa: phần đã đổi dở quay về bản trước.
        store.update_article(article_id, **before, outline_version_id=article["outline_version_id"],
                             draft_version_id=article["draft_version_id"], status=article["status"],
                             approved_version_id=article["approved_version_id"])
        raise
