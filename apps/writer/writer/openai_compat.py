"""Minimal OpenAI-compatible (/chat/completions) adapter matching the Anthropic client surface used by Llm.

Allows Writer to call Google Gemini (AI Studio), Groq, OpenAI, DeepSeek, or any OpenAI-compatible
provider configured in /ai-settings or .env without changing Llm's callers.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Any

import httpx


class OpenAiCompatError(Exception):
    def __init__(self, status_code: int, message: str, code: str = ""):
        super().__init__(f"{status_code} {message}")
        self.status_code, self.code = status_code, code


@dataclass
class _Block:
    type: str
    text: str = ""
    name: str = ""
    input: dict[str, Any] = field(default_factory=dict)


@dataclass
class _Usage:
    input_tokens: int | None = None
    output_tokens: int | None = None
    cache_read_input_tokens: int = 0
    cache_creation_input_tokens: int = 0


@dataclass
class _Message:
    content: list[_Block]
    stop_reason: str
    usage: _Usage
    model: str


def _map_stop(reason: str | None) -> str:
    if reason == "length":
        return "max_tokens"
    if reason in ("tool_calls", "function_call"):
        return "tool_use"
    # A filter or a malformed answer also ends the text early: keep its name, so nobody takes it for a finished one.
    return "end_turn" if reason in (None, "stop") else reason


def _flatten_system(system: Any) -> str:
    if isinstance(system, str):
        return system
    if isinstance(system, list):
        return "\n\n".join(
            str(item.get("text", "")) for item in system if isinstance(item, dict) and item.get("text")
        )
    return ""


def _build_payload(request: dict[str, Any], stream: bool) -> dict[str, Any]:
    msgs: list[dict[str, Any]] = []
    sys_text = _flatten_system(request.get("system"))
    if sys_text:
        msgs.append({"role": "system", "content": sys_text})
    for m in request.get("messages") or []:
        role = m.get("role", "user")
        content = m.get("content", "")
        if isinstance(content, list):
            content = "\n".join(
                str(b.get("text", "")) for b in content if isinstance(b, dict) and b.get("text")
            )
        msgs.append({"role": role, "content": str(content)})

    payload: dict[str, Any] = {
        "model": request["model"],
        "messages": msgs,
        "max_tokens": int(request.get("max_tokens") or 2048),
        "stream": stream,
    }
    tools = request.get("tools")
    if tools:
        payload["tools"] = [
            {
                "type": "function",
                "function": {
                    "name": t["name"],
                    "description": t.get("description") or "",
                    "parameters": t.get("input_schema") or {"type": "object", "properties": {}},
                },
            }
            for t in tools
        ]
        tc = request.get("tool_choice")
        if isinstance(tc, dict):
            if tc.get("type") == "any":
                payload["tool_choice"] = "required"
            elif tc.get("type") == "tool" and tc.get("name"):
                payload["tool_choice"] = {"type": "function", "function": {"name": tc["name"]}}
            else:
                payload["tool_choice"] = "auto"
    return payload


def _parse_error(response: httpx.Response) -> str:
    try:
        data = response.json()
        err = data.get("error")
        if isinstance(err, dict):
            return str(err.get("message") or err)[:260]
        if isinstance(err, str):
            return err[:260]
    except Exception:
        pass
    return (response.text or response.reason_phrase or "Request failed")[:260]


def _usage_from(raw: dict[str, Any] | None) -> _Usage:
    if not isinstance(raw, dict):
        return _Usage()
    return _Usage(
        input_tokens=raw.get("prompt_tokens"),
        output_tokens=raw.get("completion_tokens"),
    )


def _stream_error(error: Any) -> OpenAiCompatError:
    """Gemini and gateways may fail after a 200, inside the stream."""
    detail = error if isinstance(error, dict) else {"message": str(error)}
    code = detail.get("code")
    return OpenAiCompatError(code if isinstance(code, int) else 502, str(detail.get("message") or detail)[:260])


class _StreamHandle:
    def __init__(self, response: httpx.Response, model: str):
        self._response = response
        self._model = model
        self._text_parts: list[str] = []
        self._tool_name = ""
        self._tool_args: list[str] = []
        # Stays so when the connection closes before the provider says the answer is finished.
        self._stop_reason = "cut"
        self._usage = _Usage()
        self._consumed = False

    @property
    def text_stream(self) -> Iterator[str]:
        self._consumed = True
        for line in self._response.iter_lines():
            if not line or not line.startswith("data:"):
                continue
            body = line[5:].strip()
            if body == "[DONE]":
                break
            try:
                chunk = json.loads(body)
            except json.JSONDecodeError:
                continue
            if chunk.get("error"):
                raise _stream_error(chunk["error"])
            if chunk.get("model"):
                self._model = str(chunk["model"])
            if chunk.get("usage"):
                self._usage = _usage_from(chunk["usage"])
            choices = chunk.get("choices") or []
            if not choices:
                continue
            choice = choices[0]
            if choice.get("finish_reason"):
                self._stop_reason = _map_stop(choice["finish_reason"])
            delta = choice.get("delta") or {}
            piece = delta.get("content")
            if isinstance(piece, str) and piece:
                self._text_parts.append(piece)
                yield piece
            for tc in delta.get("tool_calls") or []:
                fn = tc.get("function") or {}
                if fn.get("name"):
                    self._tool_name = str(fn["name"])
                if fn.get("arguments"):
                    self._tool_args.append(str(fn["arguments"]))

    def get_final_message(self) -> _Message:
        if not self._consumed:
            for _ in self.text_stream:
                pass
        blocks: list[_Block] = []
        full_text = "".join(self._text_parts)
        if full_text:
            blocks.append(_Block(type="text", text=full_text))
        if self._tool_name:
            raw_args = "".join(self._tool_args).strip()
            try:
                parsed = json.loads(raw_args) if raw_args else {}
            except json.JSONDecodeError:
                parsed = {}
            if isinstance(parsed, dict):
                blocks.append(_Block(type="tool_use", name=self._tool_name, input=parsed))
        return _Message(content=blocks, stop_reason=self._stop_reason, usage=self._usage, model=self._model)


class _Messages:
    def __init__(self, api_key: str, base_url: str, timeout: float):
        self._api_key = api_key
        self._url = f"{base_url.rstrip('/')}/chat/completions"
        self._timeout = timeout

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }

    def create(self, **request: Any) -> _Message:
        payload = _build_payload(request, stream=False)
        with httpx.Client(timeout=self._timeout) as client:
            response = client.post(self._url, headers=self._headers(), json=payload)
        if response.status_code >= 400:
            raise OpenAiCompatError(response.status_code, _parse_error(response))
        data = response.json()
        choices = data.get("choices") or []
        if not choices:
            return _Message(content=[], stop_reason="end_turn", usage=_usage_from(data.get("usage")), model=str(data.get("model") or request["model"]))
        choice = choices[0]
        msg = choice.get("message") or {}
        blocks: list[_Block] = []
        text = msg.get("content")
        if isinstance(text, str) and text:
            blocks.append(_Block(type="text", text=text))
        for tc in msg.get("tool_calls") or []:
            fn = tc.get("function") or {}
            name = str(fn.get("name") or "")
            raw_args = fn.get("arguments")
            parsed: Any = {}
            if isinstance(raw_args, str) and raw_args.strip():
                try:
                    parsed = json.loads(raw_args)
                except json.JSONDecodeError:
                    parsed = {}
            elif isinstance(raw_args, dict):
                parsed = raw_args
            if name and isinstance(parsed, dict):
                blocks.append(_Block(type="tool_use", name=name, input=parsed))
        return _Message(
            content=blocks,
            stop_reason=_map_stop(choice.get("finish_reason")),
            usage=_usage_from(data.get("usage")),
            model=str(data.get("model") or request["model"]),
        )

    @contextmanager
    def stream(self, **request: Any) -> Iterator[_StreamHandle]:
        payload = _build_payload(request, stream=True)
        with httpx.Client(timeout=self._timeout) as client:
            with client.stream("POST", self._url, headers=self._headers(), json=payload) as response:
                if response.status_code >= 400:
                    response.read()
                    raise OpenAiCompatError(response.status_code, _parse_error(response))
                yield _StreamHandle(response, str(request["model"]))


class OpenAiCompatClient:
    def __init__(self, api_key: str, base_url: str, timeout: float = 120.0):
        self.messages = _Messages(api_key, base_url, timeout)
