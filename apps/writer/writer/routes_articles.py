from typing import Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel

from writer import views
from writer.auth import require_internal_key
from writer.be_client import BeError
from writer.errors import ApiError
from writer.ideas_service import IdeasService
from writer.llm import LlmError
from writer.models import (
    ArticleCreate,
    ArticleDetail,
    ArticleFacts,
    ArticleSummary,
    OutlineAiEdit,
    OutlineDoc,
    WritingStyle,
    ArticleTypeBody,
)
from writer.outline_service import OutlineService, dump
from writer.sse import acquire, locked_sse
from writer.source_reader import SourceReader, SourceReadError

router = APIRouter(prefix="/writing/articles")
User = Depends(require_internal_key)


class JudgeChoice(BaseModel):
    useJudge: bool = False


def _lines(values: list[str]) -> list[str]:
    return list(dict.fromkeys(v.strip() for v in values if v.strip()))


def _outlines(request: Request) -> OutlineService:
    s = request.app.state
    return OutlineService(s.store, s.be, s.llm, s.settings.knowledge_dir, s.settings)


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


@router.get("")
def list_articles(request: Request, q: str | None = None, status: str | None = None, user: str = User) -> list[ArticleSummary]:
    store = request.app.state.store
    return [views.summary(store, a) for a in store.list_articles(q, status)]


@router.post("")
def create(request: Request, body: ArticleCreate, user: str = User) -> ArticleDetail:
    store, be = request.app.state.store, request.app.state.be
    focus = " ".join(body.focus_keyword.split())
    if not focus:
        raise ApiError(400, "BAD_REQUEST", "Nhập từ khóa chính")
    if body.page_type == "rewrite":
        try: SourceReader(request.app.state.settings)._check(body.source_url or "")
        except SourceReadError as e: raise ApiError(422, "BAD_REQUEST", str(e)) from None
    article_id = store.create_article({
        "focus_keyword": focus, "secondary": _lines(body.secondary_keywords), "questions": _lines(body.questions),
        "group_id": body.group_id, "intent": body.intent, "intents": body.intents or [body.intent],
        "intent_layout": body.intent_layout, "page_type": body.page_type, "research_mode": body.research_mode, "notes": body.notes.strip(),
        "facts": body.facts.strip(), "competitor_run_id": body.competitor_run_id,
        "source_url": body.source_url if body.page_type == "rewrite" else None,
        "style": dump(body.style),
    }, user)
    try:
        similar = be.site_posts(focus)
    except BeError:
        similar = []
    return views.detail(store, article_id, similar)


@router.get("/{article_id}")
def read(request: Request, article_id: int, user: str = User) -> ArticleDetail:
    return views.detail(request.app.state.store, article_id)


@router.delete("/{article_id}", status_code=204)
def delete(request: Request, article_id: int, user: str = User) -> Response:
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


@router.post("/{article_id}/duplicate")
def duplicate(request: Request, article_id: int, user: str = User) -> ArticleDetail:
    store = request.app.state.store
    a = views.require_article(store, article_id)
    keys = ("focus_keyword", "secondary", "questions", "group_id", "intent", "intents", "intent_layout", "page_type", "research_mode", "notes", "style", "source_url", "source_json",
            "facts", "competitor_run_id")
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
def generate_outline(request: Request, article_id: int, user: str = User):
    store = request.app.state.store
    views.require_article(store, article_id)
    return locked_sse(store, article_id, lambda: _outlines(request).generate(article_id, user))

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


@router.post("/{article_id}/outline/ai-edit")
def edit_outline(request: Request, article_id: int, body: OutlineAiEdit, user: str = User) -> dict:
    def job():
        try:
            return _outlines(request).ai_edit(article_id, body.instruction, body.section_index)
        except LlmError as error:
            raise ApiError(502, "AI_ERROR", str(error)) from None

    return _held(request, article_id, job)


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
    def job():
        try:
            s = request.app.state
            return IdeasService(s.store, s.be, s.llm).ideas(article_id, body.field)
        except LlmError as error:
            raise ApiError(502, "AI_ERROR", str(error)) from None

    return _held(request, article_id, job)


@router.post("/{article_id}/outline/check")
def check_outline(request: Request, article_id: int, body: JudgeChoice, user: str = User) -> dict:
    return _held(request, article_id, lambda: _outlines(request).check(article_id, body.useJudge))
