from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field, field_validator

from writer.auth import require_internal_key
from writer.sse import sse

router = APIRouter(prefix="/writing/assistant", dependencies=[Depends(require_internal_key)])


class HistoryItem(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=1500)


class AskBody(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    page: str | None = Field(default=None, max_length=100)
    history: list[HistoryItem] = Field(default_factory=list, max_length=6)

    @field_validator("question")
    @classmethod
    def trim_question(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Câu hỏi không được để trống")
        return value


@router.post("/ask")
def ask(request: Request, body: AskBody, user: str = Depends(require_internal_key)):
    service = request.app.state.assistant
    history = [item.model_dump() for item in body.history]
    return sse(service.ask(user, body.question, body.page, history))
