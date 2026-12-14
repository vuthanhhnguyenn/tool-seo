from fastapi import APIRouter, Depends, Header, HTTPException, Path, Request
from pydantic import Field

from writer.auth import require_internal_key
from writer.models import Camel

router = APIRouter(prefix="/internal/writing/batches/topics")


class TopicPrepareRequest(Camel):
    job_id: str = Field(min_length=1)
    attempt: int = Field(gt=0)
    lease_token: str = Field(min_length=1)
    batch_id: str = Field(min_length=1)
    topic_id: str = Field(min_length=1)
    keyword: str = Field(min_length=1)
    notes: str = ""
    grant: dict


@router.post("/prepare", status_code=202)
def prepare_topic(request: Request, body: TopicPrepareRequest, _user: str = Depends(require_internal_key)):
    return request.app.state.topic_prepare.prepare(body.model_dump(by_alias=True, mode="json"))


@router.get("/attempts/{job_id}/{attempt}")
def read_topic_attempt(request: Request, job_id: str, attempt: int = Path(gt=0),
                       lease: str = Header(min_length=1, alias="x-writing-lease"),
                       _user: str = Depends(require_internal_key)):
    return request.app.state.topic_prepare.read(job_id, attempt, lease)
