import threading
from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from writer import routes_articles, routes_assistant, routes_draft, routes_groups, routes_jobs, routes_knowledge, routes_templates, routes_topic_prepare
from writer.assistant_service import AssistantService
from writer.auth import require_internal_key
from writer.be_client import BeClient, make_be_client
from writer.claude_cli import OwnerModelMiddleware
from writer.config import Settings
from writer.errors import ApiError
from writer.group_repository import GroupRepository
from writer.images import routes as image_routes
from writer.images.config import ImageSettings
from writer.job_service import WritingJobService
from writer.llm import Llm, ModelChoiceMiddleware, make_llm
from writer.presence import Presence
from writer.store import Store
from writer.topic_prepare_service import TopicPrepareService


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"code": code, "message": message}, status_code=status)


def create_app(settings: Settings | None = None, store: Store | None = None,
               be: BeClient | None = None, llm: Llm | None = None) -> FastAPI:
    """Run with `uvicorn --factory writer.main:create_app`."""
    settings = settings or Settings()
    app = FastAPI(title="SEO writer")
    # The last one added runs first, so the owner's Claude wins over a shared model.
    app.add_middleware(OwnerModelMiddleware)
    app.add_middleware(ModelChoiceMiddleware)
    app.state.settings = settings
    app.state.image_settings = ImageSettings()
    app.state.store = store or Store.connect(settings.mongodb_uri, settings.mongodb_db)
    app.state.presence = Presence()
    app.state.series_turn = threading.Semaphore(1)  # A small server writes one article of a series at a time.
    app.state.group_repository = GroupRepository(app.state.store)
    app.state.group_repository.ensure_indexes()
    app.state.be = be or make_be_client(settings)
    app.state.llm = llm or make_llm(settings, app.state.store, app.state.be.ai_providers)
    app.state.writing_jobs = WritingJobService(
        app.state.store, app.state.group_repository, settings, app.state.be, app.state.llm,
    )
    app.state.writing_jobs.ensure_indexes()
    app.state.assistant = AssistantService(app.state.store, settings, llm=app.state.llm)
    app.state.topic_prepare = TopicPrepareService(app.state.store, app.state.be, app.state.llm, settings)

    @app.exception_handler(ApiError)
    def api_error(request: Request, error: ApiError):
        return _error(error.status, error.code, error.message)

    @app.exception_handler(RequestValidationError)
    def bad_request(request: Request, error: RequestValidationError):
        details = "; ".join(f"{'.'.join(str(x) for x in e['loc'][1:])}: {e['msg']}" for e in error.errors())
        return _error(422, "BAD_REQUEST", details)

    health = APIRouter(prefix="/writing", dependencies=[Depends(require_internal_key)])

    @health.get("/health")
    def read_health() -> dict:
        return {"status": "ok"}

    app.include_router(health)
    app.include_router(routes_articles.router)
    app.include_router(routes_draft.router)
    app.include_router(image_routes.router)
    app.include_router(image_routes.standalone_router)
    app.include_router(routes_groups.router)
    app.include_router(routes_jobs.router)
    app.include_router(routes_topic_prepare.router)
    app.include_router(routes_assistant.router)
    app.include_router(routes_knowledge.router)
    app.include_router(routes_templates.router)
    return app
