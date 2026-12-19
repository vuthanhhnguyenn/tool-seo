import mongomock
import pytest
from fastapi import HTTPException
from fakes import section

from writer.store import Store
from writer.topic_prepare_service import TopicPrepareService


class Settings:
    writing_batch_live_enabled = True
    opencode_api_key = "configured"
    writing_batch_provider_id = "provider"
    knowledge_dir = "unused"


class Llm:
    def model_for(self, task):
        return "model"


def payload():
    return {"jobId": "job", "attempt": 1, "leaseToken": "lease", "batchId": "batch",
            "topicId": "topic", "keyword": "hộp carton", "notes": "note",
            "grant": {"provider": "provider", "model": "model", "inputTokenLimit": 1000, "outputTokenLimit": 100}}


def service():
    return TopicPrepareService(Store(mongomock.MongoClient().db), object(), Llm(), Settings())


def install_outline_double(monkeypatch):
    import writer.topic_prepare_service as module

    class OutlineService:
        def __init__(self, *args): pass
        def _topic_article(self, topic): return {"focus_keyword": topic["focusKeyword"]}
        def _context(self, article, locked): return ({"requiredIdeas": []}, "facts", "catalog", [], None, [])
        def _question(self, *args): return "question"
        def _evidence_packet(self, evidence): return ""
        def _doc(self, article, outline, brief, chosen, evidence): return {"outline": {"sections": [{"heading": "Section"}]}, "brief": brief}
        def _check(self, *args): return {"passed": True, "findings": []}
        def _plan_outline_links(self, article, doc): return {0: [{"targetId": "post:1"}]}

    monkeypatch.setattr(module, "OutlineService", OutlineService)


def test_replay_returns_saved_response_without_second_prepare():
    subject = service()
    calls = []
    subject._prepare_once = lambda body: calls.append(body) or {"status": "needs_review", "outputId": "out", "usage": {}, "reason": "INVALID_OUTLINE"}
    first = subject.prepare(payload())
    assert subject.prepare(payload()) == first
    assert len(calls) == 1


def test_same_attempt_with_changed_payload_conflicts():
    subject = service()
    subject._prepare_once = lambda body: {"status": "needs_review", "outputId": "out", "usage": {}, "reason": "INVALID_OUTLINE"}
    subject.prepare(payload())
    changed = payload() | {"keyword": "băng keo"}
    with pytest.raises(HTTPException) as error:
        subject.prepare(changed)
    assert error.value.status_code == 409


def test_unknown_outcome_can_only_be_read_and_is_never_reposted():
    subject = service()
    subject._prepare_once = lambda body: (_ for _ in ()).throw(TimeoutError())
    with pytest.raises(HTTPException) as error:
        subject.prepare(payload())
    assert error.value.status_code == 502
    with pytest.raises(HTTPException) as replay:
        subject.prepare(payload())
    assert replay.value.status_code == 409
    with pytest.raises(HTTPException) as read:
        subject.read("job", 1, "lease")
    assert read.value.status_code == 409


@pytest.mark.parametrize("section_count", [12, 13])
def test_fake_outline_call_enforces_the_live_section_limit(monkeypatch, section_count):
    import writer.topic_prepare_service as module

    class FakeLlm(Llm):
        def live_request(self, task, prompt, cached, user, output_token_limit):
            return {"model": "model", "max_tokens": output_token_limit, "messages": [{"content": user}]}, "version"
        def live_call(self, request):
            return {"toolInput": {"titles": ["Title", "", ""], "meta": "", "slug": "title", "focusKeyword": "keyword",
                "sections": [section(f"Section {i}", level=2 if i % 3 == 0 else 3)
                             for i in range(section_count)], "faq": []},
                    "model": "model", "stopReason": "tool_use", "usage": {"inputTokens": 10, "outputTokens": 20,
                    "cacheReadTokens": 0, "cacheWriteTokens": 0}, "durationMs": 5}

    subject = service()
    subject.llm = FakeLlm()
    install_outline_double(monkeypatch)
    monkeypatch.setattr(module, "drop_faq_sections", lambda outline: None)
    monkeypatch.setattr(module, "fill_semantic", lambda brief, outline: None)
    monkeypatch.setattr(module, "build_topic_snapshot", lambda article, doc, evidence, targets: {
        "snapshotId": "snap_test", "targets": targets[0],
    })
    monkeypatch.setattr(module, "validate_topic_snapshot", lambda snapshot: snapshot)
    subject.store.save_topic_snapshot = lambda snapshot: snapshot
    enabled = []
    subject.store.enable_live_topic_snapshot = enabled.append
    result = subject.prepare(payload() | {"grant": payload()["grant"] | {"inputTokenLimit": 100000}})
    if section_count == 13:
        assert result["status"] == "needs_review"
        assert result["reason"] == "OUTLINE_LIMIT_EXCEEDED"
        assert enabled == []
        return
    assert result.get("reason") is None, result
    assert result["status"] == "prepared"
    assert result["snapshot"]["snapshotId"] == "snap_test"
    assert result["snapshot"]["targets"] == [{"targetId": "post:1"}]
    assert enabled == ["snap_test"]
    assert result["usage"]["inputTokens"] == 10


def test_invalid_grant_is_saved_as_known_not_dispatched(monkeypatch):
    subject = service()
    install_outline_double(monkeypatch)
    subject.llm.live_call = lambda request: pytest.fail("provider must not be called")
    result = subject.prepare(payload() | {"grant": payload()["grant"] | {"model": "wrong"}})
    assert result["status"] == "needs_review"
    assert result["reason"] == "NOT_DISPATCHED:INVALID_GRANT"
    assert subject.read("job", 1, "lease") == result


@pytest.mark.parametrize(("model", "stop_reason", "input_tokens", "output_tokens", "expected"), [
    ("other-model", "end_turn", 10, 20, "MODEL_MISMATCH"),
    ("model", "max_tokens", 10, 20, "INCOMPLETE_RESPONSE"),
    ("model", "end_turn", 100001, 20, "TOKEN_LIMIT_EXCEEDED"),
])
def test_provider_usage_or_response_mismatch_is_saved_for_settlement(monkeypatch, model, stop_reason, input_tokens, output_tokens, expected):
    subject = service()
    install_outline_double(monkeypatch)
    subject.llm.live_request = lambda *args: ({"model": "model", "max_tokens": 100, "messages": []}, "prompt")
    subject.llm.live_call = lambda request: {"model": model, "stopReason": stop_reason, "text": "",
        "usage": {"inputTokens": input_tokens, "outputTokens": output_tokens, "cacheReadTokens": 0, "cacheWriteTokens": 0}}
    subject.settings.model_planning = "model"
    subject.settings.model_writing = "model"
    subject.settings.model_polish = "model"
    subject.settings.model_light = "model"
    subject.settings.model_editing = "model"
    result = subject.prepare(payload() | {"grant": payload()["grant"] | {"inputTokenLimit": 100000}})
    assert result["status"] == "needs_review"
    assert result["reason"] == expected
    assert result["usage"]["inputTokens"] == input_tokens
    assert subject.read("job", 1, "lease") == result


def test_a_failure_before_the_provider_call_is_not_an_unknown_outcome(monkeypatch):
    import writer.topic_prepare_service as module

    class BrokenOutlineService:
        def __init__(self, *args): pass
        def _topic_article(self, topic): return {"focus_keyword": topic["focusKeyword"]}
        def _context(self, article, locked): raise ConnectionError("BE down")

    monkeypatch.setattr(module, "OutlineService", BrokenOutlineService)
    got = service().prepare(payload())
    assert got["status"] == "needs_review" and got["reason"].startswith("NOT_DISPATCHED")
    assert got["usage"]["inputTokens"] == 0
