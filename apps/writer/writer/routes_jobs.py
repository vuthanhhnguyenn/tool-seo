from typing import Literal

from fastapi import APIRouter, Depends, Header, Path, Request
from pydantic import Field

from writer.auth import require_internal_key
from writer.models import Camel


router = APIRouter(prefix="/internal/writing/jobs")


class WritingJobRequest(Camel):
    omit_when_none = ("article_id", "mode", "grant")
    job_id: str = Field(min_length=1)
    attempt: int = Field(gt=0)
    lease_token: str = Field(min_length=1)
    snapshot_id: str = Field(min_length=1)
    article_id: int | None = Field(default=None, gt=0)
    expected_version_id: int | None
    section_id: str = Field(min_length=1)
    mode: Literal["live"] | None = None
    grant: dict | None = None


class CommitJobRequest(Camel):
    attempt: int = Field(gt=0)
    lease_token: str = Field(min_length=1)
    output_id: str = Field(min_length=1)


@router.get("/health")
def read_health(request: Request, _user: str = Depends(require_internal_key)) -> dict:
    return request.app.state.writing_jobs.health()


@router.post("", status_code=202)
def stage_job(request: Request, body: WritingJobRequest, _user: str = Depends(require_internal_key)) -> dict:
    return request.app.state.writing_jobs.stage(body.model_dump(by_alias=True, mode="json"))


@router.get("/snapshots/{snapshot_id}")
def read_live_snapshot(request: Request, snapshot_id: str,
                       _user: str = Depends(require_internal_key)) -> dict:
    return request.app.state.writing_jobs.live_snapshot(snapshot_id)


@router.get("/{job_id}/attempts/{attempt}")
def read_attempt(request: Request, job_id: str, attempt: int = Path(gt=0),
                 lease_token: str = Header(min_length=1, alias="x-writing-lease"),
                 _user: str = Depends(require_internal_key)) -> dict:
    return request.app.state.writing_jobs.read_attempt(job_id, attempt, lease_token)


@router.post("/{job_id}/commit")
def commit_job(request: Request, job_id: str, body: CommitJobRequest,
               user: str = Depends(require_internal_key)) -> dict:
    return request.app.state.writing_jobs.commit(job_id, body.model_dump(by_alias=True, mode="json"), user)
