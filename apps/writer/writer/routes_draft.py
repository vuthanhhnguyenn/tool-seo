from fastapi import APIRouter, Request

from writer import views
from writer.draft_service import DraftService, current_draft, require_writable
from writer.models import ArticleDetail
from writer.routes_articles import User, _held
from writer.sse import locked_sse

router = APIRouter(prefix="/writing/articles/{article_id}")


def _drafts(request: Request) -> DraftService:
    s = request.app.state
    return DraftService(s.store, s.be, s.llm)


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
