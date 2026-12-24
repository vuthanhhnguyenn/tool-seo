from writer.errors import ApiError
from writer.group_repository import GroupRepository
from writer.models import ArticleDetail, ArticleSummary
from writer.store import Store
from writer.style import style_of


def require_article(store: Store, article_id: int) -> dict:
    article = store.get_article(article_id)
    if not article:
        raise ApiError(404, "NOT_FOUND", f"Không có bài {article_id}")
    return article


def version_of(store: Store, version_id: int | None) -> dict | None:
    return store.get_version(version_id) if version_id else None


def detail(store: Store, article_id: int, similar: list[dict] | None = None) -> ArticleDetail:
    a = require_article(store, article_id)
    outline = version_of(store, a["outline_version_id"])
    draft = version_of(store, a["draft_version_id"])
    return ArticleDetail.model_validate({
        "id": a["id"],
        "runError": a["run_error"],
        "focusKeyword": a["focus_keyword"],
        "secondaryKeywords": a["secondary"],
        "questions": a["questions"],
        "groupId": a["group_id"],
        "variantGroupId": GroupRepository(store).group_id_for_article(article_id),
        "intent": a["intent"],
        "intents": a["intents"],
        "intentLayout": a["intent_layout"],
        "pageType": a["page_type"],
        "sourceUrl": a.get("source_url"),
        "source": a.get("source"),
        "researchMode": a["research_mode"],
        "research": a.get("research"),
        "notes": a["notes"],
        "facts": a["facts"],
        "competitorRunId": a["competitor_run_id"],
        "productIds": a["product_ids"],
        "style": style_of(a["style"]),
        "status": a["status"],
        "outline": outline and outline["content"],
        "outlineReport": outline and outline["report"],
        "outlineVersionId": a["outline_version_id"],
        "draft": draft and draft["content"],
        "draftReport": draft and draft["report"],
        "draftVersionId": a["draft_version_id"],
        "approvedVersionId": a["approved_version_id"],
        "skips": a["skips"],
        "images": a["images"],
        "similarTitles": similar or [],
    })


def summary(store: Store, article: dict) -> ArticleSummary:
    title = None
    draft = version_of(store, article["draft_version_id"])
    outline = version_of(store, article["outline_version_id"])
    if draft:
        title = draft["content"]["draft"]["title"] or None
    elif outline:
        title = outline["content"]["outline"]["titles"][outline["content"]["chosenTitle"]]
    return ArticleSummary(
        id=article["id"], focus_keyword=article["focus_keyword"], status=article["status"],
        page_type=article["page_type"],
        title=title, updated_at=article["updated_at"],
        missing_parts=len(draft["content"].get("incomplete") or []) if draft else 0,
        run_error=article["run_error"],
    )
