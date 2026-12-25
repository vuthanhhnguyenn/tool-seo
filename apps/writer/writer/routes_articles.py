from typing import Literal

from fastapi import APIRouter, Body, Depends, Query, Request, Response
from pydantic import BaseModel, Field

from writer import views
from writer.auth import require_internal_key
from writer.be_client import BeError
from writer.backlink_store import BacklinkHistoryStore
from writer.backlinks import validate_backlink_urls, verify_backlink
from writer.edit_service import EditService
from writer.claude_cli import with_images
from writer.complete import fill_internal_links
from writer.errors import ApiError
from writer.ideas_service import IdeasService
from writer.llm import LlmError, stream_with_model, use_model
from writer.models import (
    Camel,
    AiModelSelection,
    ArticleCreate,
    ArticleImport,
    ArticleMany, ArticleSeries,
    ArticleDetail,
    ArticleFacts,
    ArticleKeyword,
    ArticleProductList,
    ArticleProducts,
    ArticleSummary,
    GenerateOptions,
    OutlineAiEdit,
    OutlineChatRequest,
    OutlineDoc,
    WritingStyle,
    ArticleTypeBody,
)
from writer.outside import add_outside_link, external_targets
from writer.outline_service import OutlineService, dump
from writer.series_service import angle_note, plan_angles, write_whole
from writer.rename_keyword import rename_keyword
from writer.site_products import select_products
from writer.presence import Visit
from writer.sse import acquire, current_run, locked_sse, sse, start_run
from writer.product_notes import notes_for, notes_text
from writer.term_sense import sense_doc
from writer.source_reader import SourceReader, SourceReadError

router = APIRouter(prefix="/writing/articles")
User = Depends(require_internal_key)


class JudgeChoice(BaseModel):
    useJudge: bool = False


class BacklinkRequest(Camel):
    source_url: str = Field(min_length=1, max_length=2048)
    published_url: str = Field(min_length=1, max_length=2048)


class BatchOutlineSource(Camel):
    outline_version_id: int = Field(gt=0)


def _lines(values: list[str]) -> list[str]:
    return list(dict.fromkeys(v.strip() for v in values if v.strip()))


def _outlines(request: Request) -> OutlineService:
    s = request.app.state
    return OutlineService(s.store, s.be, s.llm, s.settings.knowledge_dir, s.settings)


def _backlink_history(request: Request) -> BacklinkHistoryStore:
    history = getattr(request.app.state, "backlink_history_store", None)
    if history is None:
        history = BacklinkHistoryStore(request.app.state.store)
        request.app.state.backlink_history_store = history
    return history


def _held(request: Request, article_id: int, job):
    """Runs a non-streamed AI job while holding the article."""
    store = request.app.state.store
    views.require_article(store, article_id)
    acquire(store, article_id)
    try:
        return job()
    except BeError as error:
        raise ApiError(502, "BE_ERROR", str(error)) from None
    finally:
        store.unlock(article_id)


def _advice(request: Request, article_id: int, job):
    """An AI answer that saves nothing. It can take a minute, so it does not hold the article:
    held, it refused "Viết nốt phần thiếu" and the autosave until the answer came."""
    views.require_article(request.app.state.store, article_id)
    try:
        return job()
    except LlmError as error:
        raise ApiError(502, "AI_ERROR", str(error)) from None
    except BeError as error:
        raise ApiError(502, "BE_ERROR", str(error)) from None


@router.get("/models")
def list_writing_models(request: Request, user: str = User) -> dict:
    """Available AI providers & models for the writing UI picker (never exposes API keys)."""
    llm = request.app.state.llm
    chosen = getattr(llm, "chosen", None)
    default_planning = (chosen.for_kind("planning").model if chosen and chosen.for_kind("planning") else llm.model_for("outline"))
    default_writing = (chosen.for_kind("writing").model if chosen and chosen.for_kind("writing") else llm.model_for("section"))
    env_models = [llm.model_for("outline"), llm.model_for("section"), llm.model_for("outline-chat")]
    if "openrouter.ai" in request.app.state.settings.opencode_base_url:
        # Other gateways do not know these names, so a run with one of them would only fail.
        env_models += [
            "nvidia/nemotron-3-ultra-550b-a55b:free",
            "openai/gpt-4.1-mini",
            "openai/gpt-4o-mini",
            "anthropic/claude-sonnet-4",
        ]
    env_models = list(dict.fromkeys(env_models))
    extra = getattr(llm, "extra_clients", {}) or {}
    builtin_extras: list[dict] = []
    if "gemini" in extra:
        builtin_extras.append({
            "id": "gemini",
            "name": "Google Gemini (AI Studio)",
            "models": ["gemini-2.5-flash", "gemini-2.5-pro"],
        })
    if "groq" in extra:
        builtin_extras.append({
            "id": "groq",
            "name": "Groq (Siêu nhanh)",
            "models": ["openai/gpt-oss-120b", "qwen/qwen3.8-27b"],
        })
    from_settings = chosen.list_writer_providers() if chosen else []
    listed = {provider["id"] for provider in from_settings}
    providers = [
        {"id": "env", "name": "Mặc định (.env / OpenRouter)", "models": [m for m in env_models if m]},
        *(extra for extra in builtin_extras if extra["id"] not in listed),
        *from_settings,
    ]
    return {
        "defaultPlanning": default_planning,
        "defaultWriting": default_writing,
        "providers": providers,
    }


@router.get("")
def list_articles(
    request: Request,
    q: str | None = None,
    status: str | None = None,
    limit: int | None = Query(default=None, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    user: str = User,
) -> list[ArticleSummary] | dict:
    store = request.app.state.store
    if limit is not None:
        items, total = store.list_articles_page(q, status, limit, offset)
        return {"items": [views.summary(store, article) for article in items], "total": total, "limit": limit, "offset": offset}
    return [views.summary(store, a) for a in store.list_articles(q, status)]


class IdeaLinkRequest(Camel):
    focus_keyword: str = Field(min_length=1, max_length=500)
    secondary_keywords: list[str] = Field(default_factory=list, max_length=50)
    source_url: str | None = None


@router.post("/presence")
def report_presence(request: Request, body: Visit, user: str = User) -> dict:
    """An open page says where it is and hears who else is around and what the AI is writing."""
    s = request.app.state
    return s.presence.report(body, user, s.store)


@router.post("/idea-links")
def idea_links(request: Request, body: IdeaLinkRequest, user: str = User) -> list[dict]:
    return _outlines(request).idea_links(" ".join(body.focus_keyword.split()), _lines(body.secondary_keywords), body.source_url)


def _create(request: Request, body: ArticleCreate, user: str) -> int:
    store = request.app.state.store
    focus = " ".join(body.focus_keyword.split())
    if not focus:
        raise ApiError(400, "BAD_REQUEST", "Nhập từ khóa chính")
    if body.page_type == "rewrite":
        try: SourceReader(request.app.state.settings)._check(body.source_url or "")
        except SourceReadError as e: raise ApiError(422, "BAD_REQUEST", str(e)) from None
    links = []
    if body.style.add_links and body.idea_link_urls != []:
        links = _outlines(request).idea_links(focus, _lines(body.secondary_keywords),
                                              body.source_url if body.page_type == "rewrite" else None)
        if body.idea_link_urls is not None:
            links = [link for link in links if link["url"] in body.idea_link_urls]
            if len(links) != len(set(body.idea_link_urls)):
                raise ApiError(409, "LINKS_CHANGED", "Danh sách liên kết đã thay đổi. Hãy tải lại gợi ý.")
    return store.create_article({
        "idea_links": links,
        "focus_keyword": focus, "secondary": _lines(body.secondary_keywords), "questions": _lines(body.questions),
        "group_id": body.group_id, "intent": body.intent, "intents": body.intents or [body.intent],
        "intent_layout": body.intent_layout, "page_type": body.page_type, "research_mode": body.research_mode, "notes": body.notes.strip(),
        "facts": body.facts.strip(), "competitor_run_id": body.competitor_run_id,
        "source_url": body.source_url if body.page_type == "rewrite" else None,
        "style": dump(body.style),
    }, user)


@router.post("")
def create(request: Request, body: ArticleCreate, user: str = User) -> ArticleDetail:
    store, be = request.app.state.store, request.app.state.be
    article_id = _create(request, body, user)
    try:
        similar = be.site_posts(store.get_article(article_id)["focus_keyword"])
    except BeError:
        similar = []
    return views.detail(store, article_id, similar)


def _write_in_background(request: Request, form: ArticleCreate, user: str) -> int:
    s = request.app.state
    drafts = EditService(s.store, s.be, s.llm, s.settings.writer_concurrency, s.settings.knowledge_dir,
                         cluster=s.settings.writer_cluster, refine=s.settings.writer_refine, external_links=s.settings.external_links, site_url=s.settings.site_url)
    article_id = _create(request, form, user)
    start_run(s.store, article_id, write_whole(
        _outlines(request).generate(article_id, user),
        lambda: drafts.approve_outline(article_id),
        lambda: drafts.generate(article_id, user),
        s.series_turn,
        lambda: _outlines(request).fix(article_id, user),
    ))
    return article_id


@router.post("/many")
def create_many(request: Request, body: ArticleMany, user: str = User) -> dict:
    """One article per keyword, written one after another in the background."""
    keywords = [" ".join(form.focus_keyword.split()) for form in body.articles]
    if len({k.casefold() for k in keywords}) != len(keywords):
        raise ApiError(400, "BAD_REQUEST", "Mỗi từ khóa chỉ nhập một lần")
    if not all(keywords):
        raise ApiError(400, "BAD_REQUEST", "Nhập từ khóa chính")
    if any(form.page_type == "rewrite" for form in body.articles):
        raise ApiError(400, "BAD_REQUEST", "Viết lại bài cũ chỉ tạo được từng bài")
    return {"articles": [{"id": _write_in_background(request, form, user), "keyword": keyword}
                         for form, keyword in zip(body.articles, keywords)]}


@router.post("/series")
def create_series(request: Request, body: ArticleSeries, user: str = User) -> dict:
    """Several articles for one keyword, each with its own angle, written one after another in the background."""
    s = request.app.state
    form = body.article
    if form.page_type == "rewrite":
        raise ApiError(400, "BAD_REQUEST", "Viết lại bài cũ chỉ tạo được từng bài")
    focus = " ".join(form.focus_keyword.split())
    if not focus:
        raise ApiError(400, "BAD_REQUEST", "Nhập từ khóa chính")
    titles = [views.summary(s.store, a).title for a in s.store.list_articles(focus, None) if a["focus_keyword"].casefold() == focus.casefold()]
    try:
        angles = plan_angles(s.llm, focus, _lines(form.secondary_keywords), form.intent, form.page_type, form.notes.strip(),
                             [title for title in titles if title][:10], body.count,
                             notes_text(notes_for(s.store, focus)) or (sense_doc(s.be, focus) or {}).get("text", ""))
    except LlmError as error:
        raise ApiError(502, "AI_FAILED", str(error)) from None
    made = []
    for index, angle in enumerate(angles):
        note = "\n\n".join(filter(None, [form.notes.strip(), angle_note(angle, angles[:index] + angles[index + 1:])]))
        article_id = _write_in_background(request, form.model_copy(update={"notes": note}), user)
        made.append({"id": article_id, "angle": angle.name})
    return {"articles": made}


@router.post("/import")
def import_article(request: Request, body: ArticleImport, user: str = User) -> dict:
    """Saves a finished article as a draft. Its outline is read back from its headings, so every later step works."""
    s = request.app.state
    focus = " ".join(body.focus_keyword.split())
    if not focus or body.page_type == "rewrite":
        raise ApiError(400, "BAD_REQUEST", "Bài lưu vào cần có từ khóa chính và là blog hoặc trang sản phẩm")
    content = dump(body.draft)
    draft = content["draft"]
    draft.update(focusKeyword=focus, claims=[])
    secondary = _lines(body.secondary_keywords)
    intents = body.intents or [body.intent]
    raw_titles = [t.strip() for t in body.titles if t.strip()]
    if not raw_titles:
        raw_titles = [draft["title"]]
    while len(raw_titles) < 3:
        raw_titles.append(draft["title"])
    outline = dump(OutlineDoc.model_validate({
        "outline": {
            "titles": raw_titles[:3], "h1": draft["h1"], "meta": draft["meta"], "slug": draft["slug"],
            "focusKeyword": focus, "faq": [item["question"] for item in content["faq"]],
            "sections": [{
                "heading": section["heading"], "level": section["level"], "angle": section["heading"],
                "secondary": [], "targetWords": max(40, len(section["text"].split())),
            } for section in draft["sections"]],
        },
        "chosenTitle": 0,
        "brief": {"intent": body.intent, "intents": intents, "intentLayout": body.intent_layout,
                  "pageType": body.page_type, "secondaryKeywords": secondary, "facts": body.facts.strip()},
    }))
    article_id = s.store.create_article({
        "idea_links": [], "focus_keyword": focus, "secondary": secondary, "questions": _lines(body.questions),
        "group_id": body.group_id, "intent": body.intent, "intents": intents, "intent_layout": body.intent_layout,
        "page_type": body.page_type, "research_mode": False, "notes": body.notes.strip(), "facts": body.facts.strip(),
        "competitor_run_id": body.competitor_run_id, "source_url": None, "style": dump(body.style),
    }, user)
    try:
        version = s.store.add_version(article_id, "outline", outline, None, "ai", "Dàn ý của bài lưu vào", user)
        s.store.update_article(article_id, outline_version_id=version, outline_approval_version_id=version,
                               images=[dump(image) for image in body.images])
        service = EditService(s.store, s.be, s.llm, s.settings.writer_concurrency, s.settings.knowledge_dir)
        if body.style.add_links:
            targets = _outlines(request).idea_links(focus, secondary)
            content = fill_internal_links(content, [t for t in targets if t["kind"] != "external"], focus)
            content = add_outside_link(content, {"focus_keyword": focus, "secondary": secondary},
                                       external_targets(s.settings.external_links)) or content
        report = service.check(s.store.get_article(article_id), outline, content)
        service._save(article_id, content, report, "ai", "Bài viết ở Trợ lý riêng", user)
    except Exception as error:
        s.store.delete_article(article_id)  # Never leave half an article in the list.
        if isinstance(error, BeError):
            raise ApiError(502, "BE_ERROR", str(error)) from None
        raise
    return {"id": article_id}


@router.get("/{article_id}")
def read(request: Request, article_id: int, user: str = User) -> ArticleDetail:
    return views.detail(request.app.state.store, article_id)


@router.get("/{article_id}/run")
def follow_run(request: Request, article_id: int, start: int = Query(default=0, ge=0), user: str = User):
    """The article's AI job again, from event `start`, for a page that lost its connection."""
    return sse(current_run(request.app.state.store, article_id).read(start))


@router.post("/{article_id}/run/stop", status_code=204)
def stop_run(request: Request, article_id: int, user: str = User) -> Response:
    current_run(request.app.state.store, article_id).stop()
    return Response(status_code=204)


@router.get("/{article_id}/backlinks")
def list_backlinks(request: Request, article_id: int, user: str = User) -> list[dict]:
    store = request.app.state.store
    views.require_article(store, article_id)
    return _backlink_history(request).list(article_id)


@router.post("/{article_id}/backlinks")
def check_backlink(request: Request, article_id: int, body: BacklinkRequest, user: str = User) -> dict:
    store = request.app.state.store
    views.require_article(store, article_id)
    try:
        source_url, published_url = validate_backlink_urls(
            body.source_url, body.published_url, request.app.state.settings
        )
    except ValueError as error:
        raise ApiError(422, "BAD_REQUEST", str(error)) from None
    result = verify_backlink(source_url, published_url)
    return _backlink_history(request).add(article_id, source_url, published_url, result)


@router.delete("/{article_id}", status_code=204)
def delete(request: Request, article_id: int, user: str = User) -> Response:
    if request.app.state.group_repository.group_id_for_article(article_id):
        raise ApiError(409, "GROUP_MEMBER", "Không thể xóa bài còn thuộc nhóm; hãy gỡ khỏi nhóm trước")
    _held(request, article_id, lambda: request.app.state.store.delete_article(article_id))
    return Response(status_code=204)


@router.put("/{article_id}/style")
def save_style(request: Request, article_id: int, body: WritingStyle, user: str = User) -> ArticleDetail:
    """Used by the next outline or section; what is already written stays."""
    store = request.app.state.store
    _held(request, article_id, lambda: store.update_article(article_id, style=dump(body)))
    return views.detail(store, article_id)


@router.put("/{article_id}/type")
def save_type(request: Request, article_id: int, body: ArticleTypeBody, user: str = User) -> ArticleDetail:
    """Used by the next outline and draft; what is already written stays until it is regenerated."""
    store = request.app.state.store
    if body.page_type == "rewrite":
        try: SourceReader(request.app.state.settings)._check(body.source_url or "")
        except SourceReadError as e: raise ApiError(422, "BAD_REQUEST", str(e)) from None
    _held(request, article_id, lambda: store.update_article(
        article_id, page_type=body.page_type, research_mode=1 if body.research_mode else 0, source_url=body.source_url if body.page_type == "rewrite" else None, source_json=None if body.source_url != store.get_article(article_id).get("source_url") else store.get_article(article_id).get("source_json"),
    ))
    return views.detail(store, article_id)


@router.put("/{article_id}/facts")
def save_facts(request: Request, article_id: int, body: ArticleFacts, user: str = User) -> ArticleDetail:
    """'Thông tin của Hupuna cho bài này' và lượt phân tích đối thủ, dùng cho lần lập dàn ý kế tiếp."""
    store = request.app.state.store
    _held(request, article_id, lambda: store.update_article(
        article_id, facts=body.facts.strip(), competitor_run_id=body.competitor_run_id,
    ))
    return views.detail(store, article_id)


@router.put("/{article_id}/keyword")
def save_keyword(request: Request, article_id: int, body: ArticleKeyword, user: str = User) -> ArticleDetail:
    """Đổi từ khóa chính, và đổi luôn cụm đó trong dàn ý, bài và alt ảnh."""
    keyword = " ".join(body.focus_keyword.split())
    if not keyword:
        raise ApiError(422, "BAD_REQUEST", "Hãy nhập từ khóa chính")
    s = request.app.state
    edits = EditService(s.store, s.be, s.llm, s.settings.writer_concurrency)
    _held(request, article_id, lambda: rename_keyword(_outlines(request), edits, article_id, keyword, user))
    return views.detail(s.store, article_id)


@router.put("/{article_id}/products")
def save_products(request: Request, article_id: int, body: ArticleProducts, user: str = User) -> ArticleDetail:
    """The site products this article may use; null goes back to the tool's own choice. Takes effect at the next outline."""
    store = request.app.state.store
    _held(request, article_id, lambda: store.update_article(article_id, product_ids=body.product_ids))
    return views.detail(store, article_id)


@router.get("/{article_id}/products")
def list_products(request: Request, article_id: int, user: str = User) -> ArticleProductList:
    article = views.require_article(request.app.state.store, article_id)
    try:
        products = request.app.state.be.products()
    except BeError as error:  # an empty list here would let the picker overwrite the saved choice
        raise ApiError(502, "BE_ERROR", str(error)) from None
    chosen = [] if article.get("research_mode") else select_products(
        products, [article["focus_keyword"], *article["secondary"]], article.get("product_ids"))
    items = [{"id": p["id"], "name": p.get("name") or "", "price": p.get("price"), "synced_at": p.get("syncedAt")}
             for p in chosen]
    return ArticleProductList(auto=article["product_ids"] is None, items=items, stored_ids=article["product_ids"])


@router.post("/{article_id}/duplicate")
def duplicate(request: Request, article_id: int, user: str = User) -> ArticleDetail:
    store = request.app.state.store
    a = views.require_article(store, article_id)
    keys = ("idea_links", "focus_keyword", "secondary", "questions", "group_id", "intent", "intents", "intent_layout", "page_type", "research_mode", "notes", "style", "source_url", "source_json",
            "facts", "competitor_run_id", "product_ids")
    copy = store.create_article({k: a[k] for k in keys}, user)
    outline = views.version_of(store, a["outline_version_id"])
    if outline:
        version = store.add_version(copy, "outline", outline["content"], outline["report"], "user", f"Nhân bản từ bài {article_id}", user)
        store.update_article(copy, outline_version_id=version, status="outline_review")
    return views.detail(store, copy)

@router.post("/rewrite/preview")
def rewrite_preview(request: Request, body: dict, user: str = User) -> dict:
    url = body.get("url") if isinstance(body, dict) else None
    try:
        result = SourceReader(request.app.state.settings).read(url or "")
    except SourceReadError as e:
        raise ApiError(422, "BAD_REQUEST", str(e)) from None
    result.pop("text", None)
    return result


@router.post("/{article_id}/outline/generate")
def generate_outline(
    request: Request,
    article_id: int,
    body: GenerateOptions | None = Body(default=None),
    user: str = User,
):
    store = request.app.state.store
    views.require_article(store, article_id)
    ai_model: AiModelSelection | None = body.ai_model if body else None

    return locked_sse(store, article_id, lambda: stream_with_model(
        ai_model.provider_id if ai_model else None, ai_model.model if ai_model else None,
        _outlines(request).generate(article_id, user),
    ))

@router.post("/{article_id}/research")
def research(request: Request, article_id: int, user: str = User):
    def job():
        article = views.require_article(request.app.state.store, article_id)
        from writer.research_service import ResearchService
        try:
            data = ResearchService(request.app.state.store, request.app.state.settings).run(article)
        except Exception as error:
            raise ApiError(502, "RESEARCH_ERROR", str(error)) from None
        request.app.state.store.update_article(article_id, research=data)
        return views.detail(request.app.state.store, article_id)
    return _held(request, article_id, job)


@router.put("/{article_id}/outline")
def save_outline(request: Request, article_id: int, body: OutlineDoc, user: str = User) -> dict:
    return _held(request, article_id, lambda: _outlines(request).save(article_id, body, user))


@router.post("/{article_id}/outline/snapshot")
def freeze_batch_outline(request: Request, article_id: int, body: BatchOutlineSource, user: str = User) -> dict:
    def freeze() -> dict:
        store = request.app.state.store
        article = views.require_article(store, article_id)
        if article["outline_version_id"] != body.outline_version_id:
            raise ApiError(409, "STALE_OUTLINE", "Dàn ý đã thay đổi. Hãy chọn lại phiên bản hiện tại.")
        if article["status"] not in ("writing", "draft", "approved"):
            raise ApiError(409, "OUTLINE_NOT_APPROVED", "Hãy duyệt dàn ý trước khi dùng cho lượt viết lô.")
        version = store.get_version(body.outline_version_id)
        if not version or version["article_id"] != article_id or version["kind"] != "outline":
            raise ApiError(409, "STALE_OUTLINE", "Không còn dàn ý đã chọn.")
        embedded = version["content"].get("snapshot")
        if embedded is not None:
            snapshot = store.get_live_topic_snapshot(embedded["snapshotId"])
            if snapshot is None:
                raise ApiError(409, "SNAPSHOT_NOT_ELIGIBLE", "Dàn ý này chưa được xác nhận để viết lô bằng AI.")
        else:
            approved = article.get("outline_approval_version_id")
            legacy_approved = approved is None and article["status"] in ("writing", "approved")
            if approved != body.outline_version_id and not legacy_approved:
                raise ApiError(409, "OUTLINE_NOT_APPROVED", "Hãy duyệt phiên bản dàn ý hiện tại trước khi viết lô.")
            result = _outlines(request).prepare_topic({"articleId": article_id, "outlineVersionId": body.outline_version_id})
            snapshot = result["snapshot"]
            if snapshot is None:
                raise ApiError(409, "OUTLINE_NEEDS_REVIEW", "Hãy kiểm tra lại dàn ý và chứng cứ trước khi viết lô.")
            store.enable_live_topic_snapshot(snapshot["snapshotId"])
        return {"snapshotId": snapshot["snapshotId"], "focusKeyword": snapshot["focusKeyword"]}

    return _held(request, article_id, freeze)


@router.post("/{article_id}/outline/ai-edit")
def edit_outline(request: Request, article_id: int, body: OutlineAiEdit, user: str = User) -> dict:
    def job():
        try:
            return _outlines(request).ai_edit(article_id, body.instruction, body.section_index)
        except LlmError as error:
            raise ApiError(502, "AI_ERROR", str(error)) from None

    return _held(request, article_id, job)


@router.post("/{article_id}/outline/chat")
def chat_outline(request: Request, article_id: int, body: OutlineChatRequest, user: str = User) -> dict:
    def job():
        history = [{"role": t.role, "content": t.content} for t in body.history]
        ai_model = body.ai_model
        with use_model(ai_model.provider_id if ai_model else None, ai_model.model if ai_model else None), with_images(body.images):
            return _outlines(request).chat(article_id, body.message, history, body.section_index)

    return _advice(request, article_id, job)


@router.post("/{article_id}/outline/fix")
def fix_outline(request: Request, article_id: int, user: str = User):
    """Nút "Sửa lỗi bằng AI" (§6.3): một lần outline-fix trên các lỗi đang có, lưu thành phiên bản mới."""
    store = request.app.state.store
    views.require_article(store, article_id)
    return locked_sse(store, article_id, lambda: _outlines(request).fix(article_id, user))


class IdeaRequest(BaseModel):
    field: Literal["title", "meta", "sapo"]


@router.post("/{article_id}/ideas")
def ideas(request: Request, article_id: int, body: IdeaRequest, user: str = User) -> dict:
    s = request.app.state
    return _advice(request, article_id, lambda: IdeasService(s.store, s.be, s.llm).ideas(article_id, body.field))


@router.post("/{article_id}/outline/check")
def check_outline(request: Request, article_id: int, body: JudgeChoice, user: str = User) -> dict:
    return _held(request, article_id, lambda: _outlines(request).check(article_id, body.useJudge))
