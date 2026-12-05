from fastapi import APIRouter, Depends, FastAPI

from writer.auth import require_internal_key
from writer.config import Settings
from writer.store import Store


def create_app(settings: Settings | None = None, store: Store | None = None) -> FastAPI:
    """Run with `uvicorn --factory writer.main:create_app`."""
    settings = settings or Settings()
    app = FastAPI(title="SEO writer")
    app.state.settings = settings
    app.state.store = store or Store(settings.database_path)

    router = APIRouter(prefix="/writing", dependencies=[Depends(require_internal_key)])

    @router.get("/health")
    def health() -> dict:
        return {"status": "ok"}

    app.include_router(router)
    return app
