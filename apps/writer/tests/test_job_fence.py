from fakes import HEADERS
from test_groups import create_group, prepared_snapshot

from writer.main import create_app


def create_variant(client, voice="tu_van"):
    group = create_group(client)
    response = client.post(
        f"/writing/groups/{group['id']}/variants", json={"voice": voice}, headers=HEADERS,
    )
    assert response.status_code == 201, response.text
    return group, response.json()["articleId"]


def job_request(group, article_id, *, job_id="job-test-1", attempt=1, lease_token="lease-test-token"):
    return {
        "jobId": job_id,
        "attempt": attempt,
        "leaseToken": lease_token,
        "snapshotId": group["snapshotId"],
        "articleId": article_id,
        "expectedVersionId": None,
        "sectionId": group["snapshot"]["sections"][0]["sectionId"],
    }


def test_recovery_reuses_persisted_mock_group_and_variant(client, store):
    snapshot = prepared_snapshot()
    body = {"batchId": "batch-recovery", "snapshot": snapshot}
    first = client.post("/writing/groups", json=body, headers=HEADERS)
    replay = client.post("/writing/groups", json=body, headers=HEADERS)
    assert first.status_code == replay.status_code == 201
    assert replay.json()["id"] == first.json()["id"]
    assert store.snapshots.find_one({"_id": snapshot["snapshotId"]})
    assert store.articles.database["writer_writing_groups"].count_documents({"batch_id": "batch-recovery"}) == 1

    group_id = first.json()["id"]
    first_variant = client.post(
        f"/writing/groups/{group_id}/variants", json={"voice": "tu_van"}, headers=HEADERS,
    )
    replay_variant = client.post(
        f"/writing/groups/{group_id}/variants", json={"voice": "tu_van"}, headers=HEADERS,
    )
    assert first_variant.status_code == replay_variant.status_code == 201
    assert replay_variant.json()["articleId"] == first_variant.json()["articleId"]
    assert store.articles.database["writer_writing_group_variants"].count_documents({"group_id": group_id}) == 1


def test_internal_mock_job_is_authenticated_private_and_recoverable(client, settings, store, be, llm):
    group, article_id = create_variant(client)
    body = job_request(group, article_id)

    assert client.get("/internal/writing/jobs/health").status_code == 401
    health = client.get("/internal/writing/jobs/health", headers=HEADERS)
    assert health.status_code == 200
    assert health.json() == {"mode": "mock", "ready": True}
    assert client.get("/writing/internal/writing/jobs/health", headers=HEADERS).status_code == 404

    staged = client.post("/internal/writing/jobs", json=body, headers=HEADERS)
    assert staged.status_code == 202, staged.text
    result = staged.json()
    assert result["status"] == "staged"
    assert result["mode"] == "mock"
    assert result["usage"] == {
        "mode": "mock", "inputTokens": 0, "outputTokens": 0, "cost": 0, "currency": "USD",
    }
    assert client.get(f"/writing/articles/{article_id}", headers=HEADERS).json()["draft"] is None

    restarted = create_app(settings, store, be, llm)
    from fastapi.testclient import TestClient

    recovered = TestClient(restarted)
    replay = recovered.post("/internal/writing/jobs", json=body, headers=HEADERS)
    assert replay.status_code == 202
    assert replay.json()["outputId"] == result["outputId"]

    changed = recovered.post(
        "/internal/writing/jobs", json=body | {"sectionId": "different-section"}, headers=HEADERS,
    )
    assert changed.status_code == 409

    assert llm.asked == []
    assert be.article_calls == []
    assert be.outline_calls == []


def test_job_commit_fences_wrong_lease_and_commits_once_as_mock(client, store):
    group, article_id = create_variant(client)
    body = job_request(group, article_id)
    staged = client.post("/internal/writing/jobs", json=body, headers=HEADERS)
    assert staged.status_code == 202, staged.text
    output_id = staged.json()["outputId"]
    commit_url = f"/internal/writing/jobs/{body['jobId']}/commit"

    wrong_lease = client.post(commit_url, json={
        "attempt": body["attempt"], "leaseToken": "revoked-token", "outputId": output_id,
    }, headers=HEADERS)
    assert wrong_lease.status_code == 409
    assert client.get(f"/writing/articles/{article_id}", headers=HEADERS).json()["draft"] is None

    admitted = client.post(commit_url, json={
        "attempt": body["attempt"], "leaseToken": body["leaseToken"], "outputId": output_id,
    }, headers=HEADERS)
    assert admitted.status_code == 200, admitted.text
    result = admitted.json()
    assert result["status"] == "committed"
    assert result["mode"] == "mock"
    assert result["versionId"] > 0

    detail = client.get(f"/writing/articles/{article_id}", headers=HEADERS).json()
    assert detail["draft"]["generationMode"] == "mock"
    assert "[MOCK P6.3]" in detail["draft"]["draft"]["sections"][0]["text"]
    assert detail["draft"]["incomplete"] == [-1]
    group_detail = client.get(f"/writing/groups/{group['id']}", headers=HEADERS).json()
    assert group_detail["selectedArticleId"] is None
    assert group_detail["approvedArticleId"] is None
    assert group_detail["variants"][0]["mode"] == "mock"

    replay = client.post(commit_url, json={
        "attempt": body["attempt"], "leaseToken": body["leaseToken"], "outputId": output_id,
    }, headers=HEADERS)
    assert replay.status_code == 200
    assert replay.json()["versionId"] == result["versionId"]
    assert store.versions.count_documents({"job_output_id": output_id}) == 1
    assert len(store.list_versions(article_id)) == 2


def test_manual_save_preserves_stored_mock_marker_and_ignores_client_spoof(client, store):
    group, article_id = create_variant(client)
    body = job_request(group, article_id)
    staged = client.post("/internal/writing/jobs", json=body, headers=HEADERS)
    assert staged.status_code == 202, staged.text
    committed = client.post(
        f"/internal/writing/jobs/{body['jobId']}/commit",
        json={"attempt": 1, "leaseToken": body["leaseToken"], "outputId": staged.json()["outputId"]},
        headers=HEADERS,
    )
    assert committed.status_code == 200, committed.text

    draft = client.get(f"/writing/articles/{article_id}", headers=HEADERS).json()["draft"]
    draft.pop("generationMode")
    draft["draft"]["sections"][0]["text"] = "Người dùng sửa phần này."
    saved = client.put(f"/writing/articles/{article_id}/draft", json=draft, headers=HEADERS)
    assert saved.status_code == 200, saved.text
    assert client.get(f"/writing/articles/{article_id}", headers=HEADERS).json()["draft"]["generationMode"] == "mock"

    other = client.post(
        f"/writing/groups/{group['id']}/variants", json={"voice": "chuyen_gia"}, headers=HEADERS,
    ).json()["articleId"]
    content = {
        "draft": {
            "title": "T1", "h1": "T1", "meta": "meta", "slug": "bai-viet", "focusKeyword": "thùng carton",
            "intro": "Mở bài.", "sections": [{"heading": "Chọn thùng carton", "level": 2, "text": "Nội dung.", "sourceIds": []}],
            "claims": [],
        },
        "faq": [], "incomplete": [], "links": [],
    }
    version = store.add_version(other, "draft", content, None, "user", "Bản nháp", "u@x")
    store.update_article(other, draft_version_id=version, status="draft")
    forged = content | {"generationMode": "mock"}
    saved = client.put(f"/writing/articles/{other}/draft", json=forged, headers=HEADERS)
    assert saved.status_code == 200, saved.text
    assert "generationMode" not in client.get(f"/writing/articles/{other}", headers=HEADERS).json()["draft"]


def test_regenerating_one_section_preserves_mock_marker(client, llm):
    group, article_id = create_variant(client)
    body = job_request(group, article_id)
    staged = client.post("/internal/writing/jobs", json=body, headers=HEADERS)
    assert staged.status_code == 202, staged.text
    committed = client.post(
        f"/internal/writing/jobs/{body['jobId']}/commit",
        json={"attempt": 1, "leaseToken": body["leaseToken"], "outputId": staged.json()["outputId"]},
        headers=HEADERS,
    )
    assert committed.status_code == 200, committed.text

    llm.streams = [["Nội dung thay thế từ fake writer."]]
    regenerated = client.post(
        f"/writing/articles/{article_id}/draft/sections/0/regenerate", headers=HEADERS,
    )
    assert regenerated.status_code == 200
    detail = client.get(f"/writing/articles/{article_id}", headers=HEADERS).json()
    assert detail["draft"]["generationMode"] == "mock"
    assert "Nội dung thay thế" in detail["draft"]["draft"]["sections"][0]["text"]

def test_mock_commits_four_sections_and_two_faqs_through_the_version_fence(client, llm):
    from writer.research_service import build_topic_snapshot
    from fakes import outline

    topic = {"focusKeyword": "thùng carton", "groupId": 36}
    doc = {"outline": outline("Là gì và dùng khi nào", "So sánh các loại", "Cách chọn", "Lưu ý khi đặt hàng"),
           "chosenTitle": 0, "brief": {"intent": "commercial", "pageType": "blog"}}
    doc["outline"]["focusKeyword"] = topic["focusKeyword"]
    doc["outline"]["faq"] = ["Khi nào dùng?", "Cần hỏi gì trước khi đặt?"]
    for section in doc["outline"]["sections"]:
        section["sourceIds"] = []
    snapshot = build_topic_snapshot(topic, doc, [])
    created = client.post("/writing/groups", headers=HEADERS, json={"batchId": "mock-four", "snapshot": snapshot})
    assert created.status_code == 201, created.text
    group = created.json()
    article = client.post(f"/writing/groups/{group['id']}/variants", headers=HEADERS, json={"voice": "tu_van"}).json()["articleId"]
    version = None
    for index, section in enumerate(snapshot["sections"]):
        body = job_request(group, article, job_id=f"mock-four-{index}") | {
            "expectedVersionId": version, "sectionId": section["sectionId"],
        }
        staged = client.post("/internal/writing/jobs", json=body, headers=HEADERS)
        assert staged.status_code == 202, staged.text
        committed = client.post(f"/internal/writing/jobs/{body['jobId']}/commit", headers=HEADERS,
                                json={"attempt": 1, "leaseToken": body["leaseToken"], "outputId": staged.json()["outputId"]})
        assert committed.status_code == 200, committed.text
        version = committed.json()["versionId"]
    draft = client.get(f"/writing/articles/{article}", headers=HEADERS).json()["draft"]
    assert draft["generationMode"] == "mock"
    assert draft["incomplete"] == []
    assert len(draft["draft"]["sections"]) == 4
    assert all("(nội dung thử)" in section["text"] for section in draft["draft"]["sections"])
    assert len(draft["faq"]) == 2 and all(item["answer"] for item in draft["faq"])
    assert llm.asked == []
