from fastapi import APIRouter, Request

from pydantic import BaseModel

from writer import views
from writer.errors import ApiError
from writer.draft_service import DraftService, current_draft, require_writable
from writer.edit_service import EditService
from writer.export_service import ExportService
from writer.models import ArticleDetail, Camel, DraftAiEdit, DraftDoc, DraftLink, ExportPackage, Skip, VersionSummary
from writer.routes_articles import User, _held
from writer.sse import locked_sse, sse

router = APIRouter(prefix="/writing/articles/{article_id}")


def _drafts(request: Request) -> DraftService:
    s = request.app.state
    return DraftService(s.store, s.be, s.llm, s.settings.writer_concurrency, s.settings.knowledge_dir,
                        cluster=s.settings.writer_cluster, refine=s.settings.writer_refine)


@router.post("/outline/approve")
def approve_outline(request: Request, article_id: int, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _drafts(request).approve_outline(article_id))
    return views.detail(request.app.state.store, article_id)


@router.post("/draft/generate")
def generate(request: Request, article_id: int, user: str = User):
    store = request.app.state.store
    require_writable(views.require_article(store, article_id))
    return locked_sse(store, article_id, lambda: _drafts(request).generate(article_id, user))


@router.post("/draft/sections/{index}/regenerate")
def regenerate(request: Request, article_id: int, index: int, user: str = User):
    store = request.app.state.store
    article = views.require_article(store, article_id)
    require_writable(article)
    current_draft(store, article)
    return locked_sse(store, article_id, lambda: _drafts(request).regenerate(article_id, index, user))


class JudgeChoice(BaseModel):
    useJudge: bool = False


class FindingRef(BaseModel):
    ruleId: str | None = None
    quote: str | None = None


def _edits(request: Request) -> EditService:
    s = request.app.state
    return EditService(s.store, s.be, s.llm, s.settings.writer_concurrency)


@router.put("/draft")
def save_draft(request: Request, article_id: int, body: DraftDoc, user: str = User) -> dict:
    return _held(request, article_id, lambda: _edits(request).save(article_id, body, user))


class DraftLinksBody(Camel):
    links: list[DraftLink]


@router.put("/draft/links")
def save_links(request: Request, article_id: int, body: DraftLinksBody, user: str = User) -> dict:
    return _held(request, article_id, lambda: _edits(request).set_links(article_id, body.links, user))


@router.post("/draft/links/suggest")
def suggest_links(request: Request, article_id: int, user: str = User) -> dict:
    external = request.app.state.settings.external_links
    return _held(request, article_id, lambda: _edits(request).suggest_links(article_id, external))


@router.post("/draft/ai-edit")
def ai_edit(request: Request, article_id: int, body: DraftAiEdit, user: str = User):
    service = _edits(request)
    service.require_selection(article_id, body.section_index, body.selection)
    return locked_sse(
        service.store, article_id,
        lambda: service.ai_edit(article_id, body.section_index, body.selection, body.action, body.instruction),
    )


@router.post("/draft/check")
def check_draft(request: Request, article_id: int, body: JudgeChoice, user: str = User) -> dict:
    return _held(request, article_id, lambda: _edits(request).check_draft(article_id, body.useJudge))


@router.post("/draft/fix")
def fix_draft(request: Request, article_id: int, body: FindingRef, user: str = User):
    service = _edits(request)
    current_draft(service.store, views.require_article(service.store, article_id))
    # No article lock: proposals are not saved, so autosave keeps working while they stream.
    return sse(service.fix(article_id, body.ruleId, body.quote, user))


@router.post("/draft/review")
def review_draft(request: Request, article_id: int, user: str = User):
    service = _edits(request)
    current_draft(service.store, views.require_article(service.store, article_id))
    # No article lock, như draft/fix: không ghi gì nên autosave vẫn chạy.
    return sse(service.review(article_id))


class MissingRef(BaseModel):
    quote: str | None = None


@router.post("/draft/drop-missing")
def drop_missing(request: Request, article_id: int, body: MissingRef):
    service = _edits(request)
    current_draft(service.store, views.require_article(service.store, article_id))
    # Như draft/fix: chỉ đề xuất, không ghi nên không khóa bài.
    return sse(service.drop_missing(article_id, body.quote))


@router.post("/skips")
def add_skip(request: Request, article_id: int, body: Skip, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _edits(request).add_skip(article_id, body))
    return views.detail(request.app.state.store, article_id)


@router.delete("/skips")
def remove_skip(request: Request, article_id: int, ruleId: str, quote: str | None = None, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _edits(request).remove_skip(article_id, ruleId, quote))
    return views.detail(request.app.state.store, article_id)


@router.get("/versions")
def list_versions(request: Request, article_id: int, user: str = User) -> list[VersionSummary]:
    store = request.app.state.store
    views.require_article(store, article_id)
    return [VersionSummary.model_validate({k: v for k, v in x.items() if k != "article_id"}) for x in store.list_versions(article_id)]


@router.get("/versions/{version_id}")
def read_version(request: Request, article_id: int, version_id: int, user: str = User) -> dict:
    v = _edits(request).version(article_id, version_id)
    return {"id": v["id"], "kind": v["kind"], "author": v["author"], "note": v["note"], "content": v["content"], "report": v["report"]}


@router.post("/versions/{version_id}/restore")
def restore_version(request: Request, article_id: int, version_id: int, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _edits(request).restore(article_id, version_id, user))
    return views.detail(request.app.state.store, article_id)


class Approval(BaseModel):
    draftVersionId: int


def _exports(request: Request) -> ExportService:
    s = request.app.state
    return ExportService(s.store, s.be, s.llm, s.settings.writer_concurrency)


@router.post("/approve")
def approve(request: Request, article_id: int, body: Approval, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _exports(request).approve(article_id, body.draftVersionId))
    return views.detail(request.app.state.store, article_id)


@router.get("/export")
def export(request: Request, article_id: int, user: str = User) -> ExportPackage:
    return _exports(request).export(article_id)


@router.post("/images")
def images(request: Request, article_id: int, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _exports(request).suggest_images(article_id))
    return views.detail(request.app.state.store, article_id)
