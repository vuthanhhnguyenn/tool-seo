from fastapi import APIRouter, Body, Request

from pydantic import BaseModel, Field

from writer import views
from writer.errors import ApiError
from writer.draft_service import DraftService, current_draft, require_writable
from writer.edit_service import EditService
from writer.claude_cli import with_images
from writer.export_service import ExportService
from writer.llm import LlmError, stream_with_model, use_model
from writer.models import ArticleClosing, ArticleDetail, Camel, DraftAiEdit, DraftChatRequest, DraftDoc, DraftLink, ExportPackage, FindingTarget, GenerateOptions, VersionSummary
from writer.outline_service import current_outline
from writer.routes_articles import User, _held, _outlines
from writer.series_service import write_article
from writer.sse import locked_sse, sse

router = APIRouter(prefix="/writing/articles/{article_id}")


def _drafts(request: Request) -> DraftService:
    s = request.app.state
    # EditService so that generate can also suggest links once the draft is saved.
    return EditService(s.store, s.be, s.llm, s.settings.writer_concurrency, s.settings.knowledge_dir,
                       cluster=s.settings.writer_cluster, refine=s.settings.writer_refine,
                       external_links=s.settings.external_links)


@router.post("/outline/approve")
def approve_outline(request: Request, article_id: int, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _drafts(request).approve_outline(article_id))
    return views.detail(request.app.state.store, article_id)


@router.post("/write")
def write(
    request: Request,
    article_id: int,
    body: GenerateOptions | None = Body(default=None),
    user: str = User,
):
    """Một nút "Viết bài": lập dàn ý nếu chưa có, tự sửa và duyệt, rồi viết cả bài. Chạy tiếp khi trang đã đóng."""
    store = request.app.state.store
    article = views.require_article(store, article_id)
    if article["draft_version_id"]:
        raise ApiError(409, "HAS_DRAFT", "Bài đã có nội dung. Tải lại trang để xem.")
    ai_model = body.ai_model if body else None
    outlines, drafts = _outlines(request), _drafts(request)
    outline = views.version_of(store, article["outline_version_id"])
    # Dàn ý người dùng đã sửa thì AI không tự viết lại; còn lỗi chặn thì để họ xem.
    theirs = bool(outline) and outline["author"] == "user"

    def planned() -> dict:
        outline = current_outline(store, views.require_article(store, article_id))["content"]["outline"]
        return {"title": outline.get("h1") or outline["titles"][0],
                "sections": [{"heading": s["heading"], "level": s["level"]} for s in outline["sections"]]}

    return locked_sse(store, article_id, lambda: stream_with_model(
        ai_model.provider_id if ai_model else None, ai_model.model if ai_model else None,
        write_article(
            None if article["outline_version_id"] else outlines.generate(article_id, user),
            lambda: drafts.approve_outline(article_id),
            lambda: drafts.generate(article_id, user),
            None if theirs else lambda: outlines.fix(article_id, user),
            planned,
        ),
    ))


@router.post("/draft/generate")
def generate(
    request: Request,
    article_id: int,
    body: GenerateOptions | None = Body(default=None),
    user: str = User,
):
    store = request.app.state.store
    require_writable(views.require_article(store, article_id))
    ai_model = body.ai_model if body else None

    return locked_sse(store, article_id, lambda: stream_with_model(
        ai_model.provider_id if ai_model else None, ai_model.model if ai_model else None,
        _drafts(request).generate(article_id, user, body.resume if body else False),
    ))


@router.post("/draft/sections/{index}/regenerate")
def regenerate(
    request: Request,
    article_id: int,
    index: int,
    body: GenerateOptions | None = Body(default=None),
    user: str = User,
):
    store = request.app.state.store
    article = views.require_article(store, article_id)
    require_writable(article)
    current_draft(store, article)
    ai_model = body.ai_model if body else None

    return locked_sse(store, article_id, lambda: stream_with_model(
        ai_model.provider_id if ai_model else None, ai_model.model if ai_model else None,
        _drafts(request).regenerate(article_id, index, user),
    ))


class JudgeChoice(BaseModel):
    useJudge: bool = False


class FindingRef(BaseModel):
    ruleId: str | None = None
    quote: str | None = None
    target: FindingTarget | None = None
    expectedVersionId: int | None = None


class SkipRequest(Camel):
    omit_when_none = ("target", "expected_version_id")
    rule_id: str
    quote: str | None
    target: FindingTarget | None = None
    expected_version_id: int | None = None
    reason: str = Field(min_length=5)


class SkipRemoval(Camel):
    omit_when_none = ("target", "expected_version_id")
    rule_id: str
    quote: str | None = None
    target: FindingTarget | None = None
    expected_version_id: int | None = None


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
    external_links = request.app.state.settings.external_links
    return _held(request, article_id, lambda: _edits(request).set_links(article_id, body.links, user, external_links))


@router.post("/draft/links/suggest")
def suggest_links(request: Request, article_id: int, user: str = User) -> dict:
    external = request.app.state.settings.external_links
    # No article lock, như draft/fix: không ghi gì nên PresenceBar không reload làm mất danh sách gợi ý.
    return _edits(request).suggest_links(article_id, external)


@router.post("/draft/ai-edit")
def ai_edit(request: Request, article_id: int, body: DraftAiEdit, user: str = User):
    service = _edits(request)
    prepared = service.prepare_ai_edit(article_id, body)
    return sse(service.ai_edit(article_id, body, prepared))


@router.post("/draft/chat")
def chat_draft(request: Request, article_id: int, body: DraftChatRequest, user: str = User) -> dict:
    def job():
        try:
            history = [{"role": t.role, "content": t.content} for t in body.history]
            ai_model = body.ai_model
            with use_model(ai_model.provider_id if ai_model else None, ai_model.model if ai_model else None), with_images(body.images):
                return _edits(request).chat(article_id, body.message, history, body.target)
        except LlmError as error:
            raise ApiError(502, "AI_ERROR", str(error)) from None

    return _held(request, article_id, job)


@router.post("/draft/check")
def check_draft(request: Request, article_id: int, body: JudgeChoice, user: str = User) -> dict:
    return _held(request, article_id, lambda: _edits(request).check_draft(article_id, body.useJudge))


@router.post("/draft/fix")
def fix_draft(request: Request, article_id: int, body: FindingRef, user: str = User):
    service = _edits(request)
    current_draft(service.store, views.require_article(service.store, article_id))
    target = body.target.model_dump(by_alias=True, exclude_none=True) if body.target else None
    prepared = service.prepare_fix(article_id, body.ruleId, body.quote, target, body.expectedVersionId)
    # No article lock: proposals are not saved, so autosave keeps working while they stream.
    return sse(service.fix(article_id, body.ruleId, body.quote, user, target, body.expectedVersionId, prepared))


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
def add_skip(request: Request, article_id: int, body: SkipRequest, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _edits(request).add_skip(article_id, body))
    return views.detail(request.app.state.store, article_id)


@router.delete("/skips")
def remove_skip(
    request: Request,
    article_id: int,
    body: SkipRemoval | None = Body(default=None),
    ruleId: str | None = None,
    quote: str | None = None,
    user: str = User,
) -> ArticleDetail:
    target = body.target.model_dump(by_alias=True, exclude_none=True) if body and body.target else None
    rule_id = body.rule_id if body else ruleId
    skip_quote = body.quote if body else quote
    expected_version_id = body.expected_version_id if body else None
    if rule_id is None:
        raise ApiError(400, "BAD_SKIP", "Thiếu mã lỗi cần hoàn tác")
    _held(
        request,
        article_id,
        lambda: _edits(request).remove_skip(article_id, rule_id, skip_quote, target, expected_version_id),
    )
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
    expectedRevision: int | None = Field(default=None, ge=0)


def _exports(request: Request) -> ExportService:
    s = request.app.state
    return ExportService(s.store, s.be, s.llm, s.settings.writer_concurrency, s.group_repository)


@router.post("/approve")
def approve(request: Request, article_id: int, body: Approval, user: str = User) -> ArticleDetail:
    _held(request, article_id, lambda: _exports(request).approve(
        article_id, body.draftVersionId, body.expectedRevision, user,
    ))
    return views.detail(request.app.state.store, article_id)


@router.get("/closing")
def closing(request: Request, article_id: int, user: str = User) -> ArticleClosing:
    """Bài liên quan và nguồn tham khảo đứng dưới bài; xem được trước khi duyệt."""
    return _exports(request).closing(article_id)


@router.get("/export")
def export(request: Request, article_id: int, user: str = User) -> ExportPackage:
    return _exports(request).export(article_id, request.app.state.settings.external_links)
