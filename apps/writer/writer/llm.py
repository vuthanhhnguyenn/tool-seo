"""Calls to the model: structured answers, streamed text, retries and the call log.

Talks to OpenCode Go through its Anthropic-style endpoint. No sampling parameters
and no forced tool choice, so requests stay portable between providers.
"""

import json
import re
import time
import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import replace
from urllib.parse import unquote

import anthropic
from pydantic import BaseModel, ValidationError

from writer.ai_settings import AiSettings
from writer.claude_cli import PROVIDER, ClaudeCliClient
from writer.config import Settings
from writer.openai_compat import OpenAiCompatClient, OpenAiCompatError
from writer.prompts import RULE_VERSION_PREFIX, Prompt, load_prompt, prompt_version
from writer.store import Store

TOOL = "tra_ket_qua"
ATTEMPTS = 3
WAITS = (1, 3)
# Too many calls in a minute: the count starts again within a minute, so short waits only fail again.
RATE_WAITS = (20, 45)
LONGEST_WAIT = 65
# The models think before answering and that counts against max_tokens.
# Claude thinks longer on the rewriting tasks, the others answer at once.
HEADROOM_CLAUDE, HEADROOM_OTHER = 4000, 2000
# GPT models cannot switch thinking off (they reject it with "none"): they get a reasoning effort and room for it.
HEADROOM_GPT = 8000


# planning: the outline; writing: drafting Vietnamese prose and copy; polish: fixing and editing that draft;
# light: short, simple answers.
TASK_KIND = {
    "outline": "planning", "outline-fix": "planning", "outline-edit": "planning", "outline-edit-section": "planning",
    "intro": "writing", "section": "writing", "section-fix": "polish", "drop-missing": "polish", "edit": "polish", "review": "polish",
    "refine": "editing", "complete": "editing", "factcheck": "editing", "understand": "planning", "outline-chat": "editing", "draft-chat": "editing",
    "angles": "planning", "title-ideas": "writing", "meta-ideas": "writing", "sapo-ideas": "writing",
    "faq": "light", "images": "light", "standalone-images": "light", "image-queries": "light", "image-pick": "light", "image-brief": "light", "image-edit": "light", "links": "light", "assistant": "light",
}


MODEL_OVERRIDE: ContextVar[tuple[str, str] | None] = ContextVar("writer_model_override", default=None)


@contextmanager
def use_model(provider_id: str | None, model: str | None) -> Iterator[None]:
    """Scope a per-request provider + model override to the current context (and copied worker threads)."""
    pid = (provider_id or "").strip()
    mod = (model or "").strip()
    if not pid or not mod:
        yield
        return
    token = MODEL_OVERRIDE.set((pid, mod))
    try:
        yield
    finally:
        MODEL_OVERRIDE.reset(token)


def stream_with_model(provider_id: str | None, model: str | None, events: Iterator[str]) -> Iterator[str]:
    """`use_model` for a streamed answer.

    The server runs every step of a stream in a fresh copy of the request's context, so the
    choice must be set again for each step: set once, it is lost after the first event and
    cannot be reset at the end.
    """
    try:
        while True:
            with use_model(provider_id, model):
                try:
                    item = next(events)
                except StopIteration:
                    return
            yield item
    finally:
        events.close()


class ModelChoiceMiddleware:
    """Applies the model picked on the web (header x-ai-models, see packages/shared) to the whole request."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        ref = _picked(dict(scope["headers"]).get(b"x-ai-models")) if scope["type"] == "http" else None
        with use_model(*(ref or (None, None))):
            await self.app(scope, receive, send)


def _picked(header: bytes | None) -> tuple[str, str] | None:
    # The API has already refused a malformed header; anything unreadable here means no choice.
    try:
        ref = json.loads(unquote((header or b"").decode()))["models"][0]
        return str(ref["providerId"]), str(ref["model"])
    except (ValueError, KeyError, IndexError, TypeError):
        return None


class LlmError(Exception):
    # The next call would fail as well: out of quota or money, or a refused key.
    stops = False


class LlmIncomplete(LlmError):
    """The answer stopped before it was finished."""


class _Empty(Exception):
    """The proxy answered 200 without a message."""


# Gemini: "Please retry in 23.4s."
_RETRY_IN = re.compile(r"retry in (\d+(?:\.\d+)?)\s*s", re.IGNORECASE)
_NO_MONEY = re.compile(r"credit|billing|insufficient|quota", re.IGNORECASE)


def _retryable(error: Exception) -> bool:
    if isinstance(error, anthropic.APIStatusError):
        return error.status_code == 429 or error.status_code >= 500
    if isinstance(error, OpenAiCompatError):
        return error.status_code == 429 or error.status_code >= 500
    if isinstance(error, (anthropic.APIConnectionError, _Empty)):
        return True
    # Transport errors raised while reading a stream are not wrapped by the SDK.
    return type(error).__module__.startswith(("httpx", "httpcore"))


def _rate_limited(error: Exception) -> bool:
    return getattr(error, "status_code", 0) == 429


def _wait(error: Exception, attempt: int) -> float:
    if not _rate_limited(error):
        return WAITS[attempt]
    asked = _RETRY_IN.search(str(error))
    return min(float(asked.group(1)) + 1, LONGEST_WAIT) if asked else RATE_WAITS[attempt]


def _stops(error: Exception) -> bool:
    if getattr(error, "code", "") in ("limit", "auth"):  # the owner's Claude
        return True
    # A 429 gets here after about a minute of waiting: the next parts would each wait as long and fail too.
    return getattr(error, "status_code", 0) in (401, 402, 403, 429) or bool(_NO_MONEY.search(str(error)))


def _refusal_hint(status: int, message: str) -> str | None:
    """Same words as refusalHint in apps/api/src/core/llm/llm.type.ts."""
    if status == 429:
        return "đã hết lượt gọi của khóa API lúc này. Hãy chờ vài phút rồi thử lại, hoặc chọn model khác"
    if status in (401, 402, 403) or _NO_MONEY.search(message):
        return "khóa API đã hết tiền hoặc không còn dùng được. Hãy chọn model khác, hoặc nạp tiền hay đổi khóa ở Quản trị AI"
    if status == 413:
        return "nội dung dài hơn mức model này nhận. Hãy chọn model khác"
    return None


def _parse_answer(content) -> object:
    for block in content:
        if block.type == "tool_use" and block.name == TOOL:
            return block.input
    text = "".join(b.text for b in content if b.type == "text").strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)
    return json.loads(text)


class Llm:
    def __init__(self, store: Store, client, models: dict[str, str], effort: str = "low", secret: str = "",
                 sleep: Callable[[float], None] = time.sleep, gpt_effort: str = "medium",
                 stream_calls: bool = False, force_tool: bool = False,
                 chosen: AiSettings | None = None,
                 extra_clients: dict[str, tuple[object, str]] | None = None):
        self.store, self.client, self.models = store, client, models
        self.effort, self.secret, self.sleep, self.gpt_effort = effort, secret, sleep, gpt_effort
        self.stream_calls, self.force_tool = stream_calls, force_tool
        self.chosen = chosen
        self.extra_clients = extra_clients or {}

    def _failure(self, error: Exception, model: str, message: str) -> str:
        """What the writer of the article reads; the call log keeps the provider's own words."""
        name = "Claude của bạn" if model.startswith(f"{PROVIDER}/") else model
        if name != model:
            # The owner's Claude answers in words for people; the code in front is ours.
            return f"Không gọi được {name}: {message.removeprefix(str(getattr(error, 'status_code', ''))).strip()}"
        hint = _refusal_hint(getattr(error, "status_code", 0), message)
        return f"Không gọi được {name}: {hint or message}"

    def _scrub(self, error: Exception, secret: str = "") -> str:
        text = str(error) or type(error).__name__
        for value in (self.secret, secret):
            if value:
                text = text.replace(value, "***")
        return text[:300]

    def model_for(self, task: str) -> str:
        return self.models.get(TASK_KIND.get(task, "planning")) or self.models["polish"]

    def _route(self, task: str) -> tuple[object, str, str]:
        """Client, model and key for an interactive call: per-request override, else admin page, else env.

        Budgeted batches keep the environment's model (model_for): their price list names it.
        """
        override = MODEL_OVERRIDE.get()
        if override:
            provider_id, model = override
            if provider_id == "env":
                return (self.client, model, "")
            # The admin page's key wins over the same provider's key in this service's environment.
            chosen = self.chosen.for_provider(provider_id, model) if self.chosen and provider_id != PROVIDER else None
            if chosen:
                return (chosen.client, chosen.model, chosen.secret)
            if provider_id in self.extra_clients:
                extra_client, extra_secret = self.extra_clients[provider_id]
                return (extra_client, model, extra_secret)
            # Writing with another model than the one picked would go unnoticed.
            raise LlmError("Model AI đã chọn không còn dùng được, hãy chọn model khác.")
        choice = self.chosen.for_kind(TASK_KIND.get(task, "planning")) if self.chosen else None
        return (choice.client, choice.model, choice.secret) if choice else (self.client, self.model_for(task), "")

    def live_request(self, task: str, prompt: Prompt, cached: list[str], user: str,
                     output_token_limit: int) -> tuple[dict, str]:
        """Build the exact single-call request used by a budgeted batch section."""
        rule_blocks = [block for block in cached if block.startswith(RULE_VERSION_PREFIX)]
        if rule_blocks:
            prompt = replace(prompt, version=prompt_version("\0".join((prompt.text, *rule_blocks, prompt.task))))
        request = self._request(task, prompt, cached, user, output_token_limit)
        request["max_tokens"] = output_token_limit
        return request, prompt.version

    def live_call(self, request: dict) -> dict:
        """Make exactly one provider request. Callers must reserve before entering this method."""
        started = time.monotonic()
        if self.stream_calls:
            with self.client.messages.stream(**request) as stream:
                answer = stream.get_final_message()
        else:
            answer = self.client.messages.create(**request)
        text = "".join(
            block.text for block in (getattr(answer, "content", None) or [])
            if getattr(block, "type", None) == "text" and isinstance(getattr(block, "text", None), str)
        )
        tool_input = next((
            getattr(block, "input", None) for block in (getattr(answer, "content", None) or [])
            if getattr(block, "type", None) == "tool_use" and isinstance(getattr(block, "input", None), dict)
        ), None)
        raw_usage = getattr(answer, "usage", None)
        usage = {
            "inputTokens": getattr(raw_usage, "input_tokens", None),
            "outputTokens": getattr(raw_usage, "output_tokens", None),
            "cacheReadTokens": getattr(raw_usage, "cache_read_input_tokens", 0) or 0,
            "cacheWriteTokens": getattr(raw_usage, "cache_creation_input_tokens", 0) or 0,
        }
        return {
            "text": text,
            "toolInput": tool_input,
            "model": getattr(answer, "model", None),
            "stopReason": getattr(answer, "stop_reason", None),
            "usage": usage,
            "durationMs": round((time.monotonic() - started) * 1000),
        }

    def _request(self, task: str, prompt: Prompt, cached: list[str], user: str, max_tokens: int,
                 model: str | None = None) -> dict:
        system = [{"type": "text", "text": t} for t in [prompt.text, *cached]]
        if prompt.task:
            user = f"{user}\n\n{prompt.task}"
        # Everything up to here is the same from call to call, so it is cached.
        system[-1]["cache_control"] = {"type": "ephemeral"}
        model = model or self.model_for(task)
        # 9Router exposes provider-prefixed IDs and named GPT-5 reasoning combos; GPT-4* models are non-reasoning.
        short = model.rsplit("/", 1)[-1]
        is_gpt = (short.startswith("gpt") and not short.startswith("gpt-4")) or model.endswith("-gpt")
        request = {
            "model": model,
            "max_tokens": max_tokens + (HEADROOM_CLAUDE if model.startswith("claude") else HEADROOM_GPT if is_gpt else HEADROOM_OTHER),
            "system": system,
            "messages": [{"role": "user", "content": user}],
        }
        if model.startswith(f"{PROVIDER}/") and TASK_KIND.get(task) == "light":
            request["effort"] = "low"
        if is_gpt:
            request["output_config"] = {"effort": self.gpt_effort}
        elif not model.startswith("claude"):
            # Left on, these models spend the whole output limit thinking and answer nothing.
            request["thinking"] = {"type": "disabled"}
        elif self.effort:
            request["output_config"] = {"effort": self.effort}
        return request

    def _log(self, task: str, model: str, prompt: Prompt, usage, ok: bool, error: str | None,
             duration_ms: int | None) -> None:
        self.store.log_call(
            task, model, prompt.version,
            getattr(usage, "input_tokens", None), getattr(usage, "output_tokens", None),
            getattr(usage, "cache_read_input_tokens", None), getattr(usage, "cache_creation_input_tokens", None),
            ok, error, duration_ms,
        )

    def _create(self, task: str, prompt: Prompt, request: dict, client, secret: str):
        for attempt in range(ATTEMPTS):
            started = time.monotonic()
            try:
                if self.stream_calls:
                    # Some gateways (9router) answer a plain call with an event stream; read it as one.
                    with client.messages.stream(**request) as stream:
                        answer = stream.get_final_message()
                else:
                    answer = client.messages.create(**request)
                if not getattr(answer, "content", None):
                    raise _Empty("Claude không trả về nội dung")
                return answer, round((time.monotonic() - started) * 1000)
            except Exception as error:
                duration = round((time.monotonic() - started) * 1000)
                if _retryable(error) and attempt < ATTEMPTS - 1:
                    self.sleep(_wait(error, attempt))
                    continue
                message = self._scrub(error, secret)
                self._log(task, request["model"], prompt, None, False, message, duration)
                failure = LlmError(self._failure(error, request["model"], message))
                failure.stops = _stops(error)
                raise failure from None

    def json_call(self, task: str, prompt: Prompt, cached: list[str], user: str,
                  schema: type[BaseModel], max_tokens: int) -> BaseModel:
        tool = {"name": TOOL, "description": "Gửi kết quả", "input_schema": schema.model_json_schema(by_alias=True)}
        tool_instruction = load_prompt("tool-call").text
        question = f"{user}\n\n{tool_instruction}"
        retry_instruction = ""
        client, model, secret = self._route(task)
        content, problem = question, ""
        for _ in range(2):
            rule_blocks = (block for block in cached if block.startswith(RULE_VERSION_PREFIX))
            instructions = "\0".join((prompt.text, *rule_blocks, tool_instruction, retry_instruction, prompt.task))
            prompt = replace(prompt, version=prompt_version(instructions))
            request = self._request(task, prompt, cached, content, max_tokens, model)
            # "any" stops Haiku on hhtech from writing thousands of tokens around the tool call (4x slower).
            request |= {"tools": [tool], "tool_choice": {"type": "any" if self.force_tool else "auto"}}
            # With a large brief Haiku thought until the limit and never sent the result.
            if request["model"].startswith("claude"):
                request.pop("output_config", None)
                request["thinking"] = {"type": "disabled"}
            answer, duration = self._create(task, prompt, request, client, secret)
            try:
                if answer.stop_reason == "max_tokens":
                    raise ValueError("Câu trả lời bị cắt vì quá dài, hãy viết gọn hơn")
                result = schema.model_validate(_parse_answer(answer.content))
            except (ValidationError, ValueError) as error:
                problem = str(error)[:600]
                self._log(task, request["model"], prompt, answer.usage, False, problem, duration)
                retry_instruction = load_prompt("retry").text
                content = f"{question}\n\n{retry_instruction}\n<loi>{problem}</loi>"
                continue
            self._log(task, request["model"], prompt, answer.usage, True, None, duration)
            return result
        # The call log keeps the details; they mean nothing to the writer of the article.
        raise LlmError("AI trả lời không đúng mẫu nên tool không dùng được. Hãy thử lại, nếu vẫn lỗi thì chọn model khác")

    def stream_text(self, task: str, prompt: Prompt, cached: list[str], user: str, max_tokens: int) -> Iterator[str]:
        """Yields text as it arrives. Closing the generator closes the call to Claude."""
        rule_blocks = [block for block in cached if block.startswith(RULE_VERSION_PREFIX)]
        if rule_blocks:
            prompt = replace(prompt, version=prompt_version("\0".join((prompt.text, *rule_blocks, prompt.task))))
        client, model, secret = self._route(task)
        request = self._request(task, prompt, cached, user, max_tokens, model)
        for attempt in range(ATTEMPTS):
            started = False
            began = time.monotonic()
            try:
                with client.messages.stream(**request) as stream:
                    for chunk in stream.text_stream:
                        started = True
                        yield chunk
                    final = stream.get_final_message()
                if not started:
                    raise _Empty("Claude không trả về nội dung")
            except Exception as error:
                if not started and _retryable(error) and attempt < ATTEMPTS - 1:
                    self.sleep(_wait(error, attempt))
                    continue
                message = self._scrub(error, secret)
                self._log(task, request["model"], prompt, None, False, message, round((time.monotonic() - began) * 1000))
                kind = LlmIncomplete if started else LlmError
                stops = _stops(error)
                failure = kind(f"AI ngắt giữa chừng: {message}" if started and not stops else self._failure(error, request["model"], message))
                failure.stops = stops
                raise failure from None
            finished = final.stop_reason == "end_turn"
            self._log(task, request["model"], prompt, final.usage, finished,
                      None if finished else f"stop: {final.stop_reason}", round((time.monotonic() - began) * 1000))
            if not finished:
                raise LlmIncomplete(f"Claude dừng trước khi viết xong ({final.stop_reason})")
            return


def make_llm(settings: Settings, store: Store, shared: Callable[[], list[dict]] | None = None) -> Llm:
    session = f"seo-writer-{uuid.uuid4()}"

    def make_client(api_key: str, base_url: str, kind: str = "anthropic"):
        if kind == "openai":
            return OpenAiCompatClient(api_key=api_key, base_url=base_url, timeout=120.0)
        return anthropic.Anthropic(
            api_key=api_key, base_url=base_url,
            # OpenCode Go groups requests by this header; one id per process is enough.
            # The endpoint reads x-api-key; the SDK alone only sends Authorization.
            default_headers={"x-api-key": api_key, "x-opencode-session": session},
            # Retries are handled here, so the log shows what really happened.
            max_retries=0, timeout=120.0,
        )

    client = make_client(settings.opencode_api_key, settings.opencode_base_url)
    extra_clients: dict[str, tuple[object, str]] = {}
    gemini_key = settings.resolved_gemini_key()
    if gemini_key:
        extra_clients["gemini"] = (
            OpenAiCompatClient(gemini_key, "https://generativelanguage.googleapis.com/v1beta/openai", timeout=120.0),
            gemini_key,
        )
    groq_key = settings.resolved_groq_key()
    if groq_key:
        extra_clients["groq"] = (
            OpenAiCompatClient(groq_key, "https://api.groq.com/openai/v1", timeout=120.0),
            groq_key,
        )
    extra_clients[PROVIDER] = (ClaudeCliClient(settings.be_url, settings.api_key, settings.auth_secret), "")
    chosen = AiSettings(store.articles.database["settings"], settings.api_key, make_client, shared=shared) if store else None
    return Llm(store, client, {"planning": settings.model_planning, "writing": settings.model_writing, "polish": settings.model_polish,
                "light": settings.model_light, "editing": settings.model_editing},
               settings.writer_effort, settings.opencode_api_key, gpt_effort=settings.writer_gpt_effort,
               stream_calls=settings.writer_stream_calls, force_tool=settings.writer_force_tool,
               chosen=chosen, extra_clients=extra_clients)
