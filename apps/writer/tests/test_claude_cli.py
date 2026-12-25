"""The owner's Claude as one more AI: what is sent, and that it follows one request only."""

import json

import httpx
import pytest
from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient

from writer.claude_cli import IMAGES, PASSWORD, ClaudeCliClient, OwnerModelMiddleware, with_images
from writer.errors import ApiError
from writer.llm import MODEL_OVERRIDE
from writer.openai_compat import OpenAiCompatError


def client(events: list[tuple[str, dict]], seen: list, status: int = 200) -> ClaudeCliClient:
    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if status != 200:
            return httpx.Response(status, json={"code": "X", "message": "Mật khẩu trợ lý riêng không đúng"})
        text = ": ping\n\n" + "".join(f"event: {n}\ndata: {json.dumps(d)}\n\n" for n, d in events)
        return httpx.Response(200, text=text)
    return ClaudeCliClient("http://be", "k" * 32, http=httpx.Client(transport=httpx.MockTransport(answer)))


REQUEST = {"model": "claude-cli/opus", "system": [{"type": "text", "text": "Quy tắc"}], "messages": [{"role": "user", "content": "Sửa"}]}


def test_streams_text_and_sends_the_password():
    seen: list = []
    token = PASSWORD.set("mk")
    try:
        with client([("delta", {"text": "Xin "}), ("delta", {"text": "chào"}), ("result", {"text": "Xin chào"})], seen).messages.stream(**REQUEST) as stream:
            assert list(stream.text_stream) == ["Xin ", "chào"]
            assert stream.get_final_message().stop_reason == "end_turn"
    finally:
        PASSWORD.reset(token)
    assert seen[0].headers["x-admin-password"] == "mk"
    assert json.loads(seen[0].content) == {"model": "opus", "system": "Quy tắc", "prompt": "Sửa"}


def test_reads_a_structured_answer():
    seen: list = []
    tools = [{"name": "tra_ket_qua", "input_schema": {"type": "object"}}]
    answer = client([("result", {"text": 'Đây:\n```json\n{"a": 1}\n```'})], seen).messages.create(**REQUEST, tools=tools)
    assert (answer.content[0].type, answer.content[0].input) == ("tool_use", {"a": 1})
    assert "<schema>" in json.loads(seen[0].content)["prompt"]


@pytest.mark.parametrize("events,status", [([("error", {"message": "Hết lượt"})], 200), ([], 200), ([], 403)])
def test_failures_are_not_retried(events, status):
    with pytest.raises(OpenAiCompatError) as error:
        client(events, [], status).messages.create(**REQUEST)
    assert error.value.status_code in (403, 409)


def test_the_choice_lasts_one_request_and_reaches_the_stream():
    app = FastAPI()
    app.add_middleware(OwnerModelMiddleware)

    @app.get("/")
    def read():
        def parts():
            yield f"{MODEL_OVERRIDE.get()} {PASSWORD.get()}"
        return StreamingResponse(parts())

    with TestClient(app) as http:
        got = http.get("/", headers={"x-claude-model": "haiku", "x-admin-password": "mk"}).text
        assert got == "('claude-cli', 'claude-cli/haiku') mk"
        assert http.get("/", headers={"x-admin-password": "mk"}).text == "None "


def test_pictures_go_only_to_the_owners_claude():
    seen: list = []
    with pytest.raises(ApiError) as error, with_images(["aGk="]):
        pass
    assert error.value.status == 400
    chosen = MODEL_OVERRIDE.set(("claude-cli", "claude-cli/opus"))
    try:
        with with_images(["aGk="]):
            client([("result", {"text": "ok"})], seen).messages.create(**REQUEST)
    finally:
        MODEL_OVERRIDE.reset(chosen)
    assert json.loads(seen[0].content)["images"] == ["aGk="]
    assert IMAGES.get() == ()


def test_reports_the_tokens_and_asks_for_little_thinking_only_when_told():
    seen: list = []
    usage = {"input": 900, "cached": 20000, "stored": 0, "output": 400}
    answer = client([("result", {"text": "Xong", "usage": usage})], seen).messages.create(**REQUEST, effort="low")
    assert (answer.usage.input_tokens, answer.usage.cache_read_input_tokens, answer.usage.output_tokens) == (900, 20000, 400)
    assert json.loads(seen[0].content)["effort"] == "low"
