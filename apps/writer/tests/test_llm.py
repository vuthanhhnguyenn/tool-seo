from types import SimpleNamespace as NS

import anthropic
import httpx2
import pytest
import time
from pydantic import BaseModel

from writer.llm import Llm, LlmError, LlmIncomplete
from writer.openai_compat import OpenAiCompatError, _StreamHandle
from writer.prompts import Prompt, load_prompt, prompt_version


class Answer(BaseModel):
    ok: bool


def usage(read=0, write=0):
    return NS(input_tokens=10, output_tokens=5, cache_read_input_tokens=read, cache_creation_input_tokens=write)


def tool(data, read=0):
    return NS(content=[NS(type="tool_use", name="tra_ket_qua", input=data)], stop_reason="tool_use", usage=usage(read))


def status_error(code):
    response = httpx2.Response(code, request=httpx2.Request("POST", "http://x/v1/messages"))
    return anthropic.InternalServerError(f"boom secret-key {code}", response=response, body=None)


class FakeStream:
    def __init__(self, chunks, stop="end_turn", fail=None):
        self.chunks, self.stop, self.fail, self.closed = chunks, stop, fail, False

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.closed = True

    @property
    def text_stream(self):
        yield from self.chunks
        if self.fail:
            raise self.fail

    def get_final_message(self):
        return NS(stop_reason=self.stop, usage=usage(7, 3))


class FakeClient:
    def __init__(self, created=(), streams=()):
        self.created, self.streams, self.sent = list(created), list(streams), []
        self.messages = self

    def create(self, **kwargs):
        self.sent.append(kwargs)
        item = self.created.pop(0)
        if isinstance(item, Exception):
            raise item
        return item

    def stream(self, **kwargs):
        self.sent.append(kwargs)
        item = self.streams.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


PROMPT = Prompt("p", "Viết dàn ý", "abc12345")


def llm(store, client):
    return Llm(store, client, {"planning": "claude-m", "writing": "claude-m", "polish": "claude-m", "light": "claude-m"}, effort="low", secret="secret-key", sleep=lambda s: None)


def test_json_call_caches_the_fixed_part_and_logs_usage(store):
    client = FakeClient(created=[tool({"ok": True}, read=900)])
    result = llm(store, client).json_call("outline", PROMPT, ["quy tắc", "nguồn"], "dữ liệu", Answer, 500)
    assert result == Answer(ok=True)
    sent = client.sent[0]
    assert [b.get("cache_control") for b in sent["system"]] == [None, None, {"type": "ephemeral"}]
    assert sent["tool_choice"] == {"type": "auto"} and "temperature" not in sent
    # Left to think, Haiku spent the whole limit on a large outline and never answered.
    assert sent["thinking"] == {"type": "disabled"} and "output_config" not in sent
    row = store.calls()[0]
    instructions = "\0".join((PROMPT.text, load_prompt("tool-call").text, "", PROMPT.task))
    assert (row["task"], row["cache_read_tokens"], row["prompt_version"], row["ok"]) == (
        "outline", 900, prompt_version(instructions), 1,
    )


def test_json_call_retries_once_on_a_bad_answer_then_fails(store):
    client = FakeClient(created=[tool({"ok": "x y"}), tool({})])
    with pytest.raises(LlmError):
        llm(store, client).json_call("t", PROMPT, [], "u", Answer, 100)
    assert len(client.sent) == 2
    assert "<loi>" in client.sent[1]["messages"][0]["content"]
    assert [r["ok"] for r in store.calls()] == [0, 0]


def test_json_call_reads_json_written_as_text(store):
    reply = NS(content=[NS(type="text", text='```json\n{"ok": true}\n```')], stop_reason="end_turn", usage=usage())
    assert llm(store, FakeClient(created=[reply])).json_call("t", PROMPT, [], "u", Answer, 100).ok


def test_json_call_retries_a_503_and_an_empty_answer(store):
    empty = NS(content=None, stop_reason=None, usage=None)
    client = FakeClient(created=[status_error(503), empty, tool({"ok": True})])
    assert llm(store, client).json_call("t", PROMPT, [], "u", Answer, 100).ok
    assert len(client.sent) == 3


def test_errors_never_carry_the_key(store):
    client = FakeClient(created=[status_error(503)] * 3)
    with pytest.raises(LlmError) as error:
        llm(store, client).json_call("t", PROMPT, [], "u", Answer, 100)
    assert "secret-key" not in str(error.value) and "secret-key" not in store.calls()[-1]["error"]


def test_a_refused_call_names_the_model_and_says_what_to_do(store):
    client = FakeClient(created=[status_error(401)])
    with pytest.raises(LlmError, match="khóa API đã hết tiền") as error:
        llm(store, client).json_call("t", PROMPT, [], "u", Answer, 100)
    assert "Claude" not in str(error.value).split(":")[0]


def test_stream_yields_in_order_and_logs(store):
    client = FakeClient(streams=[FakeStream(["Thùng ", "carton"])])
    assert list(llm(store, client).stream_text("section", PROMPT, [], "u", 300)) == ["Thùng ", "carton"]
    assert store.calls()[0]["cache_write_tokens"] == 3


def test_stream_cut_at_max_tokens_is_incomplete(store):
    got = []
    client = FakeClient(streams=[FakeStream(["nửa "], stop="max_tokens")])
    with pytest.raises(LlmIncomplete):
        for chunk in llm(store, client).stream_text("section", PROMPT, [], "u", 300):
            got.append(chunk)
    assert got == ["nửa "]


def test_stream_retries_before_the_first_delta_only(store):
    client = FakeClient(streams=[status_error(503), FakeStream(["a"])])
    assert list(llm(store, client).stream_text("s", PROMPT, [], "u", 100)) == ["a"]
    assert len(client.sent) == 2
    broken = FakeClient(streams=[FakeStream(["a"], fail=status_error(503)), FakeStream(["b"])])
    with pytest.raises(LlmIncomplete):
        list(llm(store, broken).stream_text("s", PROMPT, [], "u", 100))
    assert len(broken.sent) == 1


def test_stream_closes_the_call_when_the_reader_leaves(store):
    stream = FakeStream(["a", "b"])
    chunks = llm(store, FakeClient(streams=[stream])).stream_text("s", PROMPT, [], "u", 100)
    assert next(chunks) == "a"
    chunks.close()
    assert stream.closed


def test_prompt_version_comes_from_the_file(tmp_path):
    (tmp_path / "x.md").write_text("nội dung", encoding="utf-8")
    p = load_prompt("x", tmp_path)
    assert (p.text, len(p.version)) == ("nội dung", 64)


def test_the_task_instruction_follows_the_data_and_changes_the_version(store):
    client = FakeClient(streams=[FakeStream(["a"])])
    prompt = load_prompt("writer", task="section")
    list(llm(store, client).stream_text("section", prompt, ["nguồn"], "dữ liệu", 100))
    sent = client.sent[0]
    assert sent["messages"][0]["content"] == f"dữ liệu\n\n{prompt.task}"
    assert sent["system"][0]["text"] == prompt.text and prompt.version != load_prompt("writer", task="faq").version


def test_each_task_uses_the_model_that_suits_it():
    llm = Llm(None, None, {"planning": "p", "writing": "w", "polish": "f", "light": "l"})
    assert [llm.model_for(t) for t in ("outline", "outline-fix", "section", "edit", "title-ideas", "faq", "images")] == [
        "p", "p", "w", "f", "w", "l", "l",
    ]
    assert [llm.model_for(t) for t in ("intro", "review")] == ["w", "f"]


def test_calls_record_duration(store):
    class SlowClient(FakeClient):
        def create(self, **kwargs):
            time.sleep(0.02)
            return super().create(**kwargs)

    assert llm(store, SlowClient(created=[tool({"ok": True})])).json_call("outline", PROMPT, [], "u", Answer, 100).ok
    assert store.calls()[0]["duration_ms"] >= 20


def test_thinking_is_off_for_models_other_than_claude():
    llm = Llm(None, None, {"planning": "claude-haiku-5-5", "writing": "qwen3.8-flash", "polish": "p", "light": "l"})
    prompt = Prompt("p", "x", "v")
    draft = llm._request("section", prompt, [], "u", 100)
    assert draft["thinking"] == {"type": "disabled"} and "output_config" not in draft
    outline = llm._request("outline", prompt, [], "u", 100)
    assert "thinking" not in outline and outline["output_config"] == {"effort": "low"}


def test_claude_calls_leave_more_room_for_thinking():
    prompt = Prompt("p", "x", "v")
    claude = Llm(None, None, {"planning": "claude-m", "writing": "claude-m", "polish": "claude-haiku-5-5", "light": "l"})
    qwen = Llm(None, None, {"planning": "claude-m", "writing": "qwen3.8-flash", "polish": "qwen3.8-flash", "light": "l"})
    assert claude._request("section-fix", prompt, [], "u", 100)["max_tokens"] == 100 + 4000
    assert qwen._request("section-fix", prompt, [], "u", 100)["max_tokens"] == 100 + 2000


def test_the_client_sends_the_headers_opencode_needs():
    from writer.config import Settings
    from writer.llm import make_llm

    client = make_llm(Settings(api_key="k" * 32, opencode_api_key="go-key"), None).client
    assert client.default_headers["x-api-key"] == "go-key"
    assert client.default_headers["x-opencode-session"].startswith("seo-writer-")


def test_refine_uses_the_editing_model():
    llm = Llm(None, None, {"planning": "p", "writing": "w", "polish": "pol", "light": "l", "editing": "e"})
    assert llm.model_for("refine") == "e"


def test_refine_falls_back_to_polish_without_an_editing_model():
    llm = Llm(None, None, {"planning": "p", "writing": "w", "polish": "pol", "light": "l"})
    assert llm.model_for("refine") == "pol"


def test_defaults_use_haiku_for_planning_and_editing():
    from writer.config import Settings

    settings = Settings(api_key="k" * 32, _env_file=None)
    assert settings.model_planning == settings.model_editing == "claude-haiku-5-5"
    assert settings.writer_cluster == 2
    assert settings.writer_refine is True


def test_gpt_models_get_an_effort_and_more_room_instead_of_thinking_off():
    prompt = Prompt("p", "x", "v")
    gpt = Llm(None, None, {"planning": "claude-m", "writing": "gpt-6-luna", "polish": "p", "light": "l"})
    request = gpt._request("section", prompt, [], "u", 100)
    assert request["output_config"] == {"effort": "medium"} and "thinking" not in request
    assert request["max_tokens"] == 100 + 8000
    high = Llm(None, None, {"planning": "claude-m", "writing": "gpt-6-luna", "polish": "p", "light": "l"}, gpt_effort="high")
    assert high._request("section", prompt, [], "u", 100)["output_config"] == {"effort": "high"}


@pytest.mark.parametrize("model", ["cx/gpt-6.2-sol", "cx/gpt-6.2-sol[1m]", "tool-seo-gpt"])
def test_router_gpt_keeps_effort_for_json_and_text(model):
    client = FakeClient(created=[tool({"ok": True})])
    gpt = Llm(NS(log_call=lambda *args: None), client, {"planning": model}, gpt_effort="low")
    gpt.json_call("outline", PROMPT, [], "u", Answer, 500)
    for request in [client.sent[0], gpt._request("outline", PROMPT, [], "u", 500)]:
        assert request["model"] == model
        assert request["max_tokens"] == 8500
        assert request["output_config"] == {"effort": "low"}
        assert "thinking" not in request


def test_force_tool_sends_tool_choice_any(store):
    client = FakeClient(created=[tool({"ok": True})])
    forced = Llm(store, client, {"planning": "claude-m", "writing": "claude-m", "polish": "claude-m", "light": "claude-m"},
                 sleep=lambda s: None, force_tool=True)
    assert forced.json_call("outline", PROMPT, [], "dữ liệu", Answer, 500) == Answer(ok=True)
    assert client.sent[0]["tool_choice"] == {"type": "any"}


@pytest.mark.parametrize("message,waits", [
    ("You exceeded your current quota. Please retry in 23.4s.", [24.4, 24.4]),
    ("Please retry in 9000s", [65, 65]),
    ("Too many requests", [20, 45]),
])
def test_a_rate_limit_waits_for_the_next_minute(store, message, waits):
    slept = []

    class Busy:
        class messages:
            @staticmethod
            def stream(**_):
                raise OpenAiCompatError(429, message)

    model = Llm(store, Busy, {"writing": "m", "polish": "m"}, sleep=slept.append)
    with pytest.raises(LlmError, match="hết lượt gọi") as error:
        list(model.stream_text("section", PROMPT, [], "u", 10))
    assert slept == pytest.approx(waits) and error.value.stops


@pytest.mark.parametrize("lines,stop", [
    (['data: {"choices":[{"delta":{"content":"đủ."},"finish_reason":"stop"}]}', "data: [DONE]"], "end_turn"),
    (['data: {"choices":[{"delta":{"content":"dở"}}]}'], "cut"),
    (['data: {"choices":[{"delta":{"content":"dở"},"finish_reason":"content_filter"}]}'], "content_filter"),
])
def test_a_stream_is_finished_only_when_the_provider_says_so(lines, stop):
    handle = _StreamHandle(NS(iter_lines=lambda: iter(lines)), "gemini-2.5-flash")
    assert handle.get_final_message().stop_reason == stop


def test_an_error_inside_the_stream_is_not_an_answer():
    handle = _StreamHandle(NS(iter_lines=lambda: iter(['data: {"error":{"code":503,"message":"overloaded"}}'])), "m")
    with pytest.raises(OpenAiCompatError, match="overloaded"):
        handle.get_final_message()
