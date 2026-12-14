from types import SimpleNamespace

import mongomock
from fakes import HEADERS, KEY, FakeBe, report
from fastapi.testclient import TestClient

from writer.config import Settings
from writer.llm import Llm
from writer.main import create_app
from writer.prompts import Prompt
from writer.store import Store
from test_groups import prepared_snapshot


class FakeLiveLlm:
    def __init__(self, responses):
        self.responses = list(responses)
        self.requests = []
        self.calls = []

    def model_for(self, task):
        return "test-model"

    def live_request(self, task, prompt, cached, user, output_token_limit):
        request = {
            "model": self.model_for(task),
            "max_tokens": output_token_limit,
            "system": [{"type": "text", "text": prompt.text}, *cached],
            "messages": [{"role": "user", "content": f"{user}\n\n{prompt.task}"}],
        }
        self.requests.append(request)
        return request, prompt.version

    def live_call(self, request):
        self.calls.append(request)
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response


def make_live_client(tmp_path, responses):
    knowledge = tmp_path / "knowledge-live"
    knowledge.mkdir(parents=True)
    settings = Settings(
        _env_file=None, api_key=KEY, opencode_api_key="fake-credential",
        writing_batch_live_enabled=True, writing_batch_provider_id="test-provider",
        model_writing="test-model", knowledge_dir=str(knowledge), writer_refine=False,
    )
    store = Store(mongomock.MongoClient().db)
    store.get_live_topic_snapshot = store.get_topic_snapshot
    be, llm = FakeBe(), FakeLiveLlm(responses)
    client = TestClient(create_app(settings, store, be, llm))
    snapshot = prepared_snapshot()
    group_response = client.post(
        "/writing/groups", json={"batchId": "batch-live-test", "snapshot": snapshot}, headers=HEADERS,
    )
    assert group_response.status_code == 201, group_response.text
    group = group_response.json()
    store.enable_live_topic_snapshot(group["snapshotId"])
    variant = client.post(
        f"/writing/groups/{group['id']}/variants",
        json={"voice": "tu_van"}, headers=HEADERS,
    )
    assert variant.status_code == 201, variant.text
    return client, store, be, llm, group, variant.json()["articleId"]


def live_body(group, article_id, section_id, job_id, expected_version_id=None):
    return {
        "jobId": job_id,
        "attempt": 1,
        "leaseToken": f"lease-{job_id}",
        "snapshotId": group["snapshotId"],
        "articleId": article_id,
        "expectedVersionId": expected_version_id,
        "sectionId": section_id,
        "mode": "live",
        "grant": {
            "provider": "test-provider", "model": "test-model",
            "inputTokenLimit": 100000, "outputTokenLimit": 37,
        },
    }


def response(text, *, stop_reason="end_turn", model="test-model", usage=None):
    return {
        "text": text, "stopReason": stop_reason, "model": model,
        "usage": usage or {
            "inputTokens": 123, "outputTokens": 45, "cacheReadTokens": 12, "cacheWriteTokens": 3,
        },
        "durationMs": 87,
    }


def test_live_health_snapshot_and_two_section_commits_are_fenced_and_reviewable(tmp_path):
    client, store, be, llm, group, article_id = make_live_client(
        tmp_path, [response("Mở bài hoàn chỉnh."), response("Chi tiết sản phẩm.")],
    )
    assert client.get("/internal/writing/jobs/health", headers=HEADERS).json() == {
        "mode": "mock", "ready": True, "liveReady": True,
        "liveModel": "test-model", "liveProvider": "test-provider",
    }
    snapshot = client.get(
        f"/internal/writing/jobs/snapshots/{group['snapshotId']}", headers=HEADERS,
    )
    assert snapshot.status_code == 200
    assert snapshot.json()["snapshotId"] == group["snapshotId"]
    assert client.get(f"/internal/writing/jobs/snapshots/{group['snapshotId']}").status_code == 401

    intro = live_body(group, article_id, "intro", "live-intro")
    staged_intro = client.post("/internal/writing/jobs", json=intro, headers=HEADERS)
    assert staged_intro.status_code == 202, staged_intro.text
    usage = staged_intro.json()["usage"]
    assert usage == {
        "mode": "live", "model": "test-model", "inputTokens": 123, "outputTokens": 45,
        "cacheReadTokens": 12, "cacheWriteTokens": 3,
        "promptVersion": usage["promptVersion"], "durationMs": 87,
    }
    assert len(usage["promptVersion"]) == 64
    assert llm.calls[0]["max_tokens"] == 37
    lookup = client.get(
        f"/internal/writing/jobs/{intro['jobId']}/attempts/1",
        headers=HEADERS | {"x-writing-lease": intro["leaseToken"]},
    )
    assert lookup.status_code == 200
    assert lookup.json()["usage"] == usage
    replay_intro = client.post("/internal/writing/jobs", json=intro, headers=HEADERS)
    assert replay_intro.json()["outputId"] == staged_intro.json()["outputId"]
    assert len(llm.calls) == 1

    commit_intro = client.post(
        f"/internal/writing/jobs/{intro['jobId']}/commit",
        json={"attempt": 1, "leaseToken": intro["leaseToken"], "outputId": staged_intro.json()["outputId"]},
        headers=HEADERS,
    )
    assert commit_intro.status_code == 200, commit_intro.text
    assert commit_intro.json()["mode"] == "live"
    assert commit_intro.json()["usage"] == usage
    version_id = commit_intro.json()["versionId"]
    committed_lookup = client.get(
        f"/internal/writing/jobs/{intro['jobId']}/attempts/1",
        headers=HEADERS | {"x-writing-lease": intro["leaseToken"]},
    )
    assert committed_lookup.json() == commit_intro.json()

    section = live_body(group, article_id, group["snapshot"]["sections"][0]["sectionId"],
                        "live-section", version_id)
    staged_section = client.post("/internal/writing/jobs", json=section, headers=HEADERS)
    assert staged_section.status_code == 202, staged_section.text
    assert "Mở bài hoàn chỉnh." in llm.requests[1]["messages"][0]["content"]
    commit_section = client.post(
        f"/internal/writing/jobs/{section['jobId']}/commit",
        json={"attempt": 1, "leaseToken": section["leaseToken"],
              "outputId": staged_section.json()["outputId"]}, headers=HEADERS,
    )
    assert commit_section.status_code == 200, commit_section.text
    detail = client.get(f"/writing/articles/{article_id}", headers=HEADERS).json()
    assert detail["draft"]["incomplete"] == []
    assert detail["draftReport"]["passed"] is True
    group_detail = client.get(f"/writing/groups/{group['id']}", headers=HEADERS).json()
    assert group_detail["variants"][0]["status"] == "ready"
    assert group_detail["selectedArticleId"] is None
    assert group_detail["approvedArticleId"] is None
    assert len(be.article_calls) == 1
    assert be.outline_calls == []
    assert len(llm.calls) == 2


def test_live_preflight_rejects_disabled_or_over_budget_without_dispatch(tmp_path):
    client, _store, _be, llm, group, article_id = make_live_client(tmp_path, [response("unused")])
    settings = client.app.state.settings
    settings.writing_batch_live_enabled = False
    body = live_body(group, article_id, "intro", "disabled-live")
    blocked = client.post("/internal/writing/jobs", json=body, headers=HEADERS)
    assert blocked.status_code == 422
    assert blocked.json()["code"] == "JOB_NOT_DISPATCHED"
    settings.writing_batch_live_enabled = True

    missing_grant = live_body(group, article_id, "intro", "missing-grant")
    missing_grant.pop("grant")
    blocked = client.post("/internal/writing/jobs", json=missing_grant, headers=HEADERS)
    assert blocked.status_code == 422
    assert blocked.json()["code"] == "JOB_NOT_DISPATCHED"

    wrong_provider = live_body(group, article_id, "intro", "wrong-provider")
    wrong_provider["grant"]["provider"] = "different-provider"
    blocked = client.post("/internal/writing/jobs", json=wrong_provider, headers=HEADERS)
    assert blocked.status_code == 422
    assert blocked.json()["code"] == "JOB_NOT_DISPATCHED"

    body["jobId"] = "oversized-live"
    body["grant"]["inputTokenLimit"] = 1
    oversized = client.post("/internal/writing/jobs", json=body, headers=HEADERS)
    assert oversized.status_code == 422
    assert oversized.json()["code"] == "JOB_NOT_DISPATCHED"
    assert llm.calls == []


def test_live_unknown_and_rejected_outputs_never_dispatch_twice(tmp_path):
    unknown_client, unknown_store, _be, unknown_llm, group, article_id = make_live_client(
        tmp_path / "unknown", [RuntimeError("transport interrupted")],
    )
    body = live_body(group, article_id, "intro", "unknown-live")
    unknown = unknown_client.post("/internal/writing/jobs", json=body, headers=HEADERS)
    assert unknown.status_code == 409
    assert unknown.json()["code"] == "JOB_USAGE_UNKNOWN"
    replay = unknown_client.post("/internal/writing/jobs", json=body, headers=HEADERS)
    assert replay.status_code == 409
    assert replay.json()["code"] == "JOB_USAGE_UNKNOWN"
    attempt = unknown_client.get(
        f"/internal/writing/jobs/{body['jobId']}/attempts/1",
        headers=HEADERS | {"x-writing-lease": body["leaseToken"]},
    )
    assert attempt.status_code == 409
    assert len(unknown_llm.calls) == 1
    assert unknown_store.articles.database["writer_internal_job_outputs"].find_one(
        {"job_id": body["jobId"]}
    )["status"] == "unknown"

    rejected_client, _store, _be, rejected_llm, group, article_id = make_live_client(
        tmp_path / "rejected", [response("Một câu bị cắt", stop_reason="max_tokens")],
    )
    rejected_body = live_body(group, article_id, "intro", "rejected-live")
    rejected = rejected_client.post("/internal/writing/jobs", json=rejected_body, headers=HEADERS)
    assert rejected.status_code == 202
    assert rejected.json()["status"] == "rejected"
    assert rejected.json()["reason"] == "truncated_output"
    assert rejected.json()["usage"]["inputTokens"] == 123
    assert rejected_client.post("/internal/writing/jobs", json=rejected_body, headers=HEADERS).json() == rejected.json()
    assert len(rejected_llm.calls) == 1

    empty_client, _store, _be, empty_llm, group, article_id = make_live_client(
        tmp_path / "empty", [response("", stop_reason="end_turn")],
    )
    empty_body = live_body(group, article_id, "intro", "empty-live")
    empty = empty_client.post("/internal/writing/jobs", json=empty_body, headers=HEADERS)
    assert empty.status_code == 202
    assert empty.json()["status"] == "rejected"
    assert empty.json()["reason"] == "empty_output"
    assert len(empty_llm.calls) == 1


def test_live_grant_or_effective_model_mismatch_never_commits_or_retries(tmp_path):
    client, store, _be, llm, group, article_id = make_live_client(
        tmp_path, [response("Mở bài", model="provider-routed-other-model")],
    )
    body = live_body(group, article_id, "intro", "wrong-response-model")
    wrong_grant = body | {"grant": body["grant"] | {"model": "not-configured"}}
    rejected = client.post("/internal/writing/jobs", json=wrong_grant, headers=HEADERS)
    assert rejected.status_code == 422
    assert rejected.json()["code"] == "JOB_NOT_DISPATCHED"
    assert llm.calls == []

    mismatch = client.post("/internal/writing/jobs", json=body, headers=HEADERS)
    assert mismatch.status_code == 409
    assert mismatch.json()["code"] == "JOB_USAGE_UNKNOWN"
    assert len(llm.calls) == 1
    assert store.articles.database["writer_internal_job_outputs"].find_one(
        {"job_id": body["jobId"]}
    )["status"] == "unknown"


def test_live_stage_rejects_an_existing_mock_draft(tmp_path):
    client, _store, _be, llm, group, article_id = make_live_client(tmp_path, [])
    section_id = group["snapshot"]["sections"][0]["sectionId"]
    mock_body = live_body(group, article_id, section_id, "mock-before-live")
    mock_body.pop("mode")
    mock_body.pop("grant")
    staged = client.post("/internal/writing/jobs", json=mock_body, headers=HEADERS)
    assert staged.status_code == 202
    committed = client.post(
        f"/internal/writing/jobs/{mock_body['jobId']}/commit",
        json={"attempt": 1, "leaseToken": mock_body["leaseToken"], "outputId": staged.json()["outputId"]},
        headers=HEADERS,
    )
    assert committed.status_code == 200

    live = live_body(group, article_id, "intro", "live-after-mock", committed.json()["versionId"])
    rejected = client.post("/internal/writing/jobs", json=live, headers=HEADERS)
    assert rejected.status_code == 422
    assert rejected.json()["code"] == "JOB_NOT_DISPATCHED"
    assert llm.calls == []


def test_llm_live_adapter_uses_one_request_and_exact_output_cap():
    class Messages:
        def __init__(self):
            self.requests = []

        def create(self, **request):
            self.requests.append(request)
            return SimpleNamespace(
                content=[SimpleNamespace(type="text", text="Một phần hoàn chỉnh.")],
                model="test-model", stop_reason="end_turn",
                usage=SimpleNamespace(input_tokens=20, output_tokens=8,
                                      cache_read_input_tokens=3, cache_creation_input_tokens=2),
            )

    messages = Messages()
    llm = Llm(None, SimpleNamespace(messages=messages), {
        "planning": "test-model", "writing": "test-model", "polish": "test-model",
        "light": "test-model", "editing": "test-model",
    })
    prompt = Prompt("section", "prompt text", "base-version", "task instruction")
    request, prompt_version = llm.live_request(
        "section", prompt, ["cached context"], "section packet", output_token_limit=17,
    )
    answer = llm.live_call(request)
    assert request["max_tokens"] == 17
    assert prompt_version == "base-version"
    assert answer["text"] == "Một phần hoàn chỉnh."
    assert answer["model"] == "test-model"
    assert answer["usage"] == {
        "inputTokens": 20, "outputTokens": 8, "cacheReadTokens": 3, "cacheWriteTokens": 2,
    }
    assert len(messages.requests) == 1
