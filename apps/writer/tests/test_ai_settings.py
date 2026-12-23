import mongomock
import pytest
from pymongo.errors import PyMongoError

from tests.test_llm import Answer, FakeClient, FakeStream, tool
from writer.ai_settings import AiSettings, open_sealed
from writer.llm import Llm, LlmError
from writer.prompts import Prompt

SECRET = "k" * 32
# Sealed by apps/api/src/core/llm/secret-box.ts, so both services are checked against one text.
SEALED = "v1:wTRQKXO3kRMQ5VQ+:9g+g0+H87s05qGDlNX6igfeJLf4cr6va7XNTUJsE6WTdyE8ZFw=="
KEY = "sk-khoa-viet-bai-1234"
PROMPT = Prompt("Luật", "Việc", "v1")


class SilentStore:
    def __init__(self):
        self.calls = []

    def log_call(self, *args):
        self.calls.append(args)


def settings_doc(**provider):
    return {"_id": "ai_config", "value": {
        "providers": {"hh": {"kind": "anthropic", "baseUrl": "https://ai.test", "key": SEALED, "enabled": True} | provider},
        "routes": {"writer-writing": [{"providerId": "hh", "model": "claude-moi"}]},
    }}


def chosen(doc, client=None, clock=lambda: 0.0):
    collection = mongomock.MongoClient().db["settings"]
    if doc:
        collection.insert_one(doc)
    made = []

    def make(key, base_url):
        made.append((key, base_url))
        return client or object()

    return AiSettings(collection, SECRET, make, clock), made, collection


def test_reads_the_key_sealed_by_the_api():
    assert open_sealed(SEALED, SECRET) == KEY
    assert open_sealed(SEALED, "x" * 32) is None
    assert open_sealed("", SECRET) is None


def test_chosen_model_is_used_only_for_its_task():
    other = FakeClient(created=[tool({"ok": True})])
    own = FakeClient(created=[tool({"ok": True})])
    settings, made, _ = chosen(settings_doc(), other)
    llm = Llm(SilentStore(), own, {"planning": "p", "writing": "w", "polish": "f"}, chosen=settings)
    llm.json_call("title-ideas", PROMPT, [], "x", Answer, 100)
    llm.json_call("outline", PROMPT, [], "x", Answer, 100)
    assert made == [(KEY, "https://ai.test")]
    assert other.sent[0]["model"] == "claude-moi"
    assert own.sent[0]["model"] == "p"


def test_streaming_uses_the_chosen_model_and_hides_its_key():
    client = FakeClient(streams=[FakeStream([], fail=ValueError(f"bad {KEY}"))])
    settings, _, _ = chosen(settings_doc(), client)
    llm = Llm(SilentStore(), FakeClient(), {"writing": "w", "polish": "f"}, chosen=settings)
    with pytest.raises(LlmError) as error:
        list(llm.stream_text("section", PROMPT, [], "x", 100))
    assert KEY not in str(error.value)
    assert client.sent[0]["model"] == "claude-moi"


def test_budgeted_batches_keep_the_environment_model():
    settings, _, _ = chosen(settings_doc())
    llm = Llm(SilentStore(), FakeClient(), {"writing": "w", "polish": "f"}, chosen=settings)
    assert llm.live_request("section", PROMPT, [], "x", 100)[0]["model"] == "w"


@pytest.mark.parametrize("doc", [
    None, settings_doc(enabled=False), settings_doc(kind="unknown"), settings_doc(key="v1:hong:hong"),
])
def test_unusable_choice_falls_back_to_the_environment(doc):
    assert chosen(doc)[0].for_kind("writing") is None


def test_openai_compatible_provider_is_supported():
    choice = chosen(settings_doc(kind="openai"))[0].for_kind("writing")
    assert choice is not None and choice.model == "claude-moi"


def test_a_change_is_picked_up_without_a_restart():
    now = [0.0]
    settings, _, collection = chosen(settings_doc(), clock=lambda: now[0])
    assert settings.for_kind("writing").model == "claude-moi"
    collection.update_one({"_id": "ai_config"}, {"$set": {"value.routes.writer-writing": [{"providerId": "hh", "model": "khac"}]}})
    now[0] = 16.0
    assert settings.for_kind("writing").model == "khac"


def test_database_failure_does_not_stop_writing():
    class Down:
        def find_one(self, _):
            raise PyMongoError("down")

    assert AiSettings(Down(), SECRET, lambda *_: None).for_kind("writing") is None
