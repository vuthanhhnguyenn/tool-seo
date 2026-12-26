import json

import httpx

from fakes import HEADERS
from writer.assistant_service import AssistantService


def _sse(*items):
    return "".join(f"data: {json.dumps(item)}\n\n" for item in items)


def test_assistant_streams_deltas_and_citations(settings, store):
    payload = _sse(
        {"type": "response.output_text.delta", "delta": "Dùng giấy kraft."},
        {"type": "response.completed", "response": {"output": [{"content": [{"annotations": [
            {"type": "url_citation", "title": "Nguồn", "url": "https://example.com"},
        ]}]}]}},
    )
    http = httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(200, text=payload)))
    service = AssistantService(store, settings, http)
    events = list(service.ask("u", "Giấy kraft là gì?", None, []))
    assert 'event: delta\ndata: {"text": "Dùng giấy kraft."}' in events[0]
    assert '"sources": [{"title": "Nguồn", "url": "https://example.com"}]' in events[-1]
    assert '"usedWeb": true' in events[-1]
    assert store.calls()[-1]["task"] == "assistant"


def test_assistant_falls_back_when_gateway_rejects_stream(settings, store):
    calls = []

    def handler(request):
        calls.append(json.loads(request.content))
        if calls[-1]["stream"]:
            return httpx.Response(400, json={"error": "stream unsupported"})
        return httpx.Response(200, json={"output": [{"content": [{"type": "output_text", "text": "Đáp án nhanh."}]}]})

    service = AssistantService(store, settings, httpx.Client(transport=httpx.MockTransport(handler)))
    events = list(service.ask("u", "Câu hỏi", "/writing/1", [{"role": "user", "text": "x" * 2000}]))
    assert len(calls) == 2 and calls[0]["stream"] is True and calls[1]["stream"] is False
    assert calls[1]["input"][0]["content"] == "x" * 1500
    assert calls[1]["input"][-1]["content"].startswith("Trang đang mở")
    assert 'event: delta\ndata: {"text": "Đáp án nhanh."}' in events[0]
    assert events[-1].startswith("event: done")


def test_assistant_http_failure_returns_error(settings, store):
    http = httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(503)))
    service = AssistantService(store, settings, http)
    events = list(service.ask("u", "Câu hỏi", None, []))
    assert events[-1].startswith("event: error")
    assert store.calls()[-1]["ok"] == 0


def test_assistant_timeout_returns_error(settings, store):
    def handler(request):
        raise httpx.ReadTimeout("late")

    service = AssistantService(store, settings, httpx.Client(transport=httpx.MockTransport(handler)))
    events = list(service.ask("u", "Câu hỏi", None, []))
    assert events[-1].startswith("event: error")


def test_assistant_uses_shared_llm_when_provided(settings, store):
    class FakeLlm:
        def __init__(self):
            self.calls = []

        def stream_text(self, task, prompt, cached, user, max_tokens):
            self.calls.append((task, user, max_tokens))
            yield "Màng PE co giãn, "
            yield "màng bóng khí chống sốc."

    fake = FakeLlm()
    service = AssistantService(store, settings, llm=fake)
    events = list(service.ask("u", "Màng PE khác màng bóng khí chỗ nào?", "/writing/1", [{"role": "user", "text": "Hỏi trước"}]))
    assert fake.calls[0][0] == "assistant"
    assert "Lịch sử hội thoại gần nhất:" in fake.calls[0][1]
    assert "Màng PE khác màng bóng khí chỗ nào?" in fake.calls[0][1]
    assert 'event: delta\ndata: {"text": "Màng PE co giãn, "}' in events[0]
    assert 'event: delta\ndata: {"text": "màng bóng khí chống sốc."}' in events[1]
    assert events[-1].startswith("event: done")


def test_assistant_rate_limit_is_per_user(settings, store):
    service = AssistantService(store, settings)
    for _ in range(20):
        assert service._allowed("u")
    assert not service._allowed("u")
    assert service._allowed("other")


def test_assistant_route_validates_and_streams_in_order(client):
    response = client.post("/writing/assistant/ask", json={"question": "   "}, headers=HEADERS)
    assert response.status_code == 422
    response = client.post("/writing/assistant/ask", json={"question": "x" * 501}, headers=HEADERS)
    assert response.status_code == 422

    class FakeAssistant:
        def ask(self, user, question, page, history):
            yield 'event: delta\ndata: {"text": "Xin chào"}\n\n'
            yield 'event: done\ndata: {"sources": [], "usedWeb": false}\n\n'

    client.app.state.assistant = FakeAssistant()
    response = client.post("/writing/assistant/ask", json={"question": "   Bao bì?  "}, headers=HEADERS)
    assert response.status_code == 200 and response.headers["content-type"].startswith("text/event-stream")
    assert response.text.index("event: delta") < response.text.index("event: done")
