from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field, model_validator

from writer.auth import require_internal_key
from writer.errors import ApiError
from writer.models import WritingStyle
from writer.research_service import validate_topic_snapshot


router = APIRouter(prefix="/writing/groups", dependencies=[Depends(require_internal_key)])
User = Depends(require_internal_key)


class GroupCreate(BaseModel):
    batchId: str = Field(min_length=1)
    snapshotId: str | None = Field(default=None, min_length=1)
    snapshot: dict | None = None

    @model_validator(mode="after")
    def _one_snapshot_source(self):
        if (self.snapshot is None) == (self.snapshotId is None):
            raise ValueError("Cần truyền snapshot hoặc snapshotId")
        return self


class VariantCreate(BaseModel):
    voice: Literal["tu_van", "chuyen_gia", "than_thien", "thuyet_phuc"] | None = None
    style: WritingStyle | None = None

    @model_validator(mode="after")
    def _tone_matches(self):
        if self.voice is None and self.style is None:
            raise ValueError("Cần truyền voice hoặc style")
        if self.voice and self.style and self.voice != self.style.tone:
            raise ValueError("voice phải khớp style.tone")
        return self


class GroupSelection(BaseModel):
    articleId: int = Field(gt=0)
    expectedVersionId: int = Field(gt=0)
    expectedRevision: int = Field(ge=0)
    confirmUnapprove: bool = False


def _repo(request: Request):
    return request.app.state.group_repository


def _group_or_404(repo, group_id: str) -> dict:
    group = repo.get_group(group_id)
    if not group:
        raise ApiError(404, "NOT_FOUND", "Không có nhóm bài này")
    return group


@router.get("")
def list_groups(request: Request, user: str = User) -> list[dict]:
    return _repo(request).list_groups()


@router.get("/{group_id}")
def read_group(request: Request, group_id: str, user: str = User) -> dict:
    return _group_or_404(_repo(request), group_id)


@router.post("", status_code=201)
def create_group(request: Request, body: GroupCreate, user: str = User) -> dict:
    store = request.app.state.store
    if body.snapshot is not None:
        raw = body.snapshot
    else:
        raw = store.get_topic_snapshot(body.snapshotId)
        if raw is None:
            raise ApiError(404, "SNAPSHOT_NOT_FOUND", "Không có snapshot chủ đề này")
    try:
        snapshot = validate_topic_snapshot(raw)
    except (ValueError, TypeError) as error:
        raise ApiError(422, "INVALID_SNAPSHOT", str(error)) from None
    group_id = _repo(request).create_group(body.batchId, snapshot)
    return _group_or_404(_repo(request), group_id)


@router.post("/{group_id}/variants", status_code=201)
def create_variant(request: Request, group_id: str, body: VariantCreate, user: str = User) -> dict:
    repo = _repo(request)
    if not repo.groups.find_one({"_id": group_id}):
        raise ApiError(404, "NOT_FOUND", "Không có nhóm bài này")
    voice = body.style.tone if body.style else body.voice
    style = body.style.model_dump(by_alias=True, mode="json") if body.style else None
    article_id = repo.create_variant(group_id, voice, user, style)
    if article_id is None:
        raise ApiError(409, "SNAPSHOT_NOT_FOUND", "Không thể tạo bản từ snapshot đã lưu")
    return {"articleId": article_id}


@router.post("/{group_id}/select")
def select_variant(request: Request, group_id: str, body: GroupSelection, user: str = User) -> dict:
    repo = _repo(request)
    result = repo.select_article(
        group_id, body.articleId, body.expectedVersionId, body.expectedRevision, body.confirmUnapprove,
    )
    errors = {
        "NOT_FOUND": (404, "Không có nhóm bài này"),
        "NOT_MEMBER": (404, "Bản này không thuộc nhóm"),
        "STALE_REVISION": (409, "Nhóm đã thay đổi, hãy tải lại"),
        "STALE_VERSION": (409, "Bản thảo đã thay đổi, hãy tải lại"),
        "CONFIRM_UNAPPROVE": (409, "Cần xác nhận hủy duyệt bản hiện tại trước khi đổi"),
    }
    if result in errors:
        status, message = errors[result]
        raise ApiError(status, result, message)
    return _group_or_404(repo, group_id)
