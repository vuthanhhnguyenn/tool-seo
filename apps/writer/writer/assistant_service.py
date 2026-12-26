"""Quick, bounded research answers for the writing workspace."""

import json
import threading
import time
from collections import defaultdict, deque
from collections.abc import Iterator

import httpx

from writer.config import Settings
from writer.llm import Llm, LlmError
from writer.prompts import load_prompt
from writer.sse import event
from writer.store import Store


class AssistantService:
    def __init__(self, store: Store, settings: Settings, http: httpx.Client | None = None, llm: Llm | None = None):
        self.store, self.settings, self.llm = store, settings, llm
        self.http = http or httpx.Client(timeout=settings.assistant_timeout)
        self._requests: dict[str, deque[float]] = defaultdict(deque)
        self._guard = threading.Lock()

    def _allowed(self, user: str) -> bool:
        now = time.monotonic()
        with self._guard:
            requests = self._requests[user]
            while requests and requests[0] <= now - 60:
                requests.popleft()
            if len(requests) >= 20:
                return False
            requests.append(now)
            return True

    def ask(self, user: str, question: str, page: str | None, history: list[dict]) -> Iterator[str]:
        prompt = load_prompt("assistant")
        model = self.settings.model_light
        if not self._allowed(user):
            yield event("error", {"message": "Hỏi hơi nhanh, chờ vài giây rồi thử lại."})
            return

        messages = []
        for item in history[-6:]:
            text = item.get("text", "")[:1500]
            if text.strip():
                messages.append({"role": item["role"], "content": text})
        context = (f"Trang đang mở (chỉ để hiểu ngữ cảnh): {page[:100]}\n" if page else "")
        messages.append({"role": "user", "content": context + question.strip()})
        if self.llm is not None:
            yield from self._ask_via_llm(prompt, messages)
            return
        body = {
            "model": model,
            "instructions": prompt.text,
            "input": messages,
            "stream": True,
            "tools": [{"type": "web_search"}],
            "reasoning": {"effort": "low"},
            "max_output_tokens": self.settings.assistant_max_tokens,
        }
        url = self.settings.opencode_base_url.rstrip("/") + "/v1/responses"
        headers = {"Authorization": "Bearer " + self.settings.opencode_api_key}
        started = time.monotonic()
        text = ""
        sources: list[dict] = []
        used_web = False
        try:
            with self.http.stream("POST", url, headers=headers, json=body,
                                  timeout=self.settings.assistant_timeout) as response:
                response.raise_for_status()
                for line in response.iter_lines():
                    if not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if not raw or raw == "[DONE]":
                        continue
                    item = json.loads(raw)
                    kind = item.get("type")
                    if kind == "response.output_text.delta":
                        delta = item.get("delta", "")
                        if delta:
                            text += delta
                            yield event("delta", {"text": delta})
                    elif kind in ("response.completed", "response.done"):
                        sources = _sources(item.get("response", item))
                        used_web = _used_web(item.get("response", item))
            self._log(prompt, model, True, None, started)
            yield event("done", {"sources": sources, "usedWeb": used_web or bool(sources)})
        except (httpx.HTTPError, ValueError, json.JSONDecodeError) as error:
            # A stream that has already emitted text cannot safely be replayed.
            if text:
                self._log(prompt, model, False, str(error), started)
                yield event("error", {"message": "Kết nối bị gián đoạn, hãy thử lại."})
                return
            try:
                fallback = {**body, "stream": False}
                response = self.http.post(url, headers=headers, json=fallback,
                                          timeout=self.settings.assistant_timeout)
                response.raise_for_status()
                payload = response.json()
                text = _output_text(payload)
                sources = _sources(payload)
                used_web = _used_web(payload)
                if not text:
                    raise ValueError("empty response")
                self._log(prompt, model, True, None, started)
                yield event("delta", {"text": text})
                yield event("done", {"sources": sources, "usedWeb": used_web or bool(sources)})
            except (httpx.HTTPError, ValueError, json.JSONDecodeError) as fallback_error:
                self._log(prompt, model, False, str(fallback_error), started)
                yield event("error", {"message": "Không tra cứu được lúc này, hãy thử lại."})

    def _ask_via_llm(self, prompt, messages: list[dict]) -> Iterator[str]:
        if len(messages) > 1:
            prior = "\n".join(
                f"{'Người dùng' if m['role'] == 'user' else 'Trợ lý'}: {m['content']}"
                for m in messages[:-1]
            )
            user_text = f"Lịch sử hội thoại gần nhất:\n{prior}\n\nCâu hỏi hiện tại:\n{messages[-1]['content']}"
        else:
            user_text = messages[-1]["content"]
        text = ""
        try:
            for chunk in self.llm.stream_text("assistant", prompt, [], user_text, self.settings.assistant_max_tokens):
                if chunk:
                    text += chunk
                    yield event("delta", {"text": chunk})
            if not text.strip():
                yield event("error", {"message": "AI không trả về nội dung, hãy thử lại."})
                return
            yield event("done", {"sources": [], "usedWeb": False})
        except LlmError as error:
            yield event("error", {"message": str(error) or "Không tra cứu được lúc này, hãy thử lại."})

    def _log(self, prompt, model, ok, error, started):
        self.store.log_call("assistant", model, prompt.version, None, None, None, None,
                            ok, (error or "")[:300] or None,
                            round((time.monotonic() - started) * 1000))


def _output_text(payload: dict) -> str:
    return "".join(content.get("text", "") for item in payload.get("output", [])
                   for content in item.get("content", []) if content.get("type") == "output_text")


def _sources(payload: dict) -> list[dict]:
    response = payload.get("response", payload)
    output = response.get("output", [])
    annotations = [annotation for item in output for content in item.get("content", [])
                   for annotation in content.get("annotations", [])]
    out, seen = [], set()
    for annotation in annotations:
        if annotation.get("type") != "url_citation":
            continue
        url = annotation.get("url")
        if url and url not in seen:
            seen.add(url)
            out.append({"title": annotation.get("title") or url, "url": url})
    return out


def _used_web(payload: dict) -> bool:
    response = payload.get("response", payload)
    return any(item.get("type", "").startswith("web_search") for item in response.get("output", []))
