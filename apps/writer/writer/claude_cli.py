"""The owner's own Claude (Claude Code on the API machine), offered as one more AI.

The browser sends the chosen model and the owner's password with each request. They live only as long as
that request, and the API's plugin checks the password. Background jobs never carry them.
"""

import json
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any

import httpx

from writer.be_client import sign_jwt
from writer.errors import ApiError
from writer.openai_compat import OpenAiCompatError, _Block, _flatten_system, _Message, _Usage
from writer.prompts import load_prompt

PROVIDER = "claude-cli"
PASSWORD: ContextVar[str] = ContextVar("claude_cli_password", default="")
# Pictures (base64) the owner pasted into the chat beside an article.
IMAGES: ContextVar[tuple[str, ...]] = ContextVar("claude_cli_images", default=())
# The API sends a ping every 15 seconds, also while the call waits for its turn.
TIMEOUT = httpx.Timeout(60.0, connect=10.0)


@contextmanager
def with_images(images: list[str]) -> Iterator[None]:
    """Only the owner's Claude gets the pictures; a shared model would answer without having seen them."""
    from writer.llm import MODEL_OVERRIDE

    chosen = MODEL_OVERRIDE.get()
    if images and not (chosen and chosen[0] == PROVIDER):
        raise ApiError(400, "IMAGES_NEED_CLAUDE", "Chỉ Claude của bạn đọc được ảnh. Chọn Claude ở ô AI rồi gửi lại.")
    token = IMAGES.set(tuple(images))
    try:
        yield
    finally:
        IMAGES.reset(token)


class OwnerModelMiddleware:
    """Pure ASGI, so the choice also reaches the threads that run the endpoint and its stream."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        from writer.llm import MODEL_OVERRIDE

        headers = dict(scope.get("headers") or []) if scope["type"] == "http" else {}
        model = headers.get(b"x-claude-model", b"").decode("latin-1")
        if not model:
            return await self.app(scope, receive, send)
        chosen = MODEL_OVERRIDE.set((PROVIDER, f"{PROVIDER}/{model}"))
        password = PASSWORD.set(headers.get(b"x-admin-password", b"").decode("latin-1"))
        try:
            await self.app(scope, receive, send)
        finally:
            PASSWORD.reset(password)
            MODEL_OVERRIDE.reset(chosen)


def _prompt(request: dict[str, Any]) -> str:
    parts = [str(m["content"]) for m in request["messages"]]
    for tool in request.get("tools") or []:
        parts.append(f"{load_prompt('cli-json').text}\n<schema>{json.dumps(tool['input_schema'], ensure_ascii=False)}</schema>")
    return "\n\n".join(part for part in parts if part)


def _usage(raw: dict | None) -> _Usage:
    raw = raw or {}
    return _Usage(raw.get("input"), raw.get("output"), raw.get("cached") or 0, raw.get("stored") or 0)


def _json_in(text: str) -> dict | None:
    """The object in the answer, even when a word or a code fence slipped in around it."""
    start, end = text.find("{"), text.rfind("}")
    try:
        found = json.loads(text[start:end + 1]) if 0 <= start < end else None
    except json.JSONDecodeError:
        return None
    return found if isinstance(found, dict) else None


class _Stream:
    def __init__(self, response: httpx.Response, request: dict[str, Any]):
        self._response, self._request = response, request
        self._text, self._final, self._read, self._usage = "", "", False, _Usage()

    @property
    def text_stream(self) -> Iterator[str]:
        self._read = True
        name = ""
        for line in self._response.iter_lines():
            if line.startswith("event:"):
                name = line[6:].strip()
            elif line.startswith("data:"):
                data = json.loads(line[5:])
                if name == "delta":
                    self._text += data["text"]
                    yield data["text"]
                elif name == "error":
                    # 409: asking again at once would not help.
                    raise OpenAiCompatError(409, str(data["message"]), str(data.get("code") or ""))
                elif name == "result":
                    self._final = data["text"]
                    self._usage = _usage(data.get("usage"))
        if not self._final and not self._text:
            raise OpenAiCompatError(409, "Claude không trả lời")

    def get_final_message(self) -> _Message:
        if not self._read:
            for _ in self.text_stream:
                pass
        text = self._final or self._text
        tools = self._request.get("tools")
        found = _json_in(text) if tools else None
        block = _Block("tool_use", name=tools[0]["name"], input=found) if found is not None else _Block("text", text=text)
        return _Message([block], "end_turn", self._usage, self._request["model"])


class _Messages:
    def __init__(self, base_url: str, api_key: str, auth_secret: str, http: httpx.Client | None):
        self._url = f"{base_url.rstrip('/')}/claude-cli/complete"
        self._api_key, self._auth_secret = api_key, auth_secret
        self._http = http or httpx.Client(timeout=TIMEOUT)

    @contextmanager
    def stream(self, **request: Any) -> Iterator[_Stream]:
        headers = {"x-api-key": self._api_key, "x-admin-password": PASSWORD.get()}
        if self._auth_secret:
            headers["Authorization"] = f"Bearer {sign_jwt(self._auth_secret)}"
        body = {"model": request["model"].removeprefix(f"{PROVIDER}/"), "prompt": _prompt(request)}
        # Sent apart: it is the same for every call about one article, and Claude reads it again almost for free.
        if system := _flatten_system(request.get("system")):
            body["system"] = system
        if effort := request.get("effort"):
            body["effort"] = effort
        if images := IMAGES.get():
            body["images"] = list(images)
        if request.get("web"):
            body["web"] = True
        with self._http.stream("POST", self._url, headers=headers, json=body) as response:
            if response.status_code >= 400:
                response.read()
                try:
                    message = str(response.json().get("message"))
                except ValueError:
                    message = f"API trả lỗi {response.status_code}"
                raise OpenAiCompatError(response.status_code, message)
            yield _Stream(response, request)

    def create(self, **request: Any) -> _Message:
        with self.stream(**request) as stream:
            return stream.get_final_message()


class ClaudeCliClient:
    def __init__(self, base_url: str, api_key: str, auth_secret: str = "", http: httpx.Client | None = None):
        self.messages = _Messages(base_url, api_key, auth_secret, http)
