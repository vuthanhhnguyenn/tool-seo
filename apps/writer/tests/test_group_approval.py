from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from fakes import HEADERS, outline, report

from writer.group_repository import content_hash
from writer.research_service import build_topic_snapshot


def prepared_snapshot():
    topic = {
        "focusKeyword": "thùng carton",
        "secondaryKeywords": [],
        "questions": [],
        "groupId": 36,
        "intent": "commercial",
        "pageType": "blog",
    }
    doc = {
        "outline": outline("Chọn thùng carton") | {"focusKeyword": "thùng carton"},
        "chosenTitle": 0,
        "brief": {"intent": "commercial", "pageType": "blog"},
    }
    doc["outline"]["sections"][0]["sourceIds"] = []
    return build_topic_snapshot(topic, doc, [])


def make_group(client, store):
    response = client.post(
        "/writing/groups", json={"batchId": "batch-approval", "snapshot": prepared_snapshot()}, headers=HEADERS,
    )
    assert response.status_code == 201, response.text
    group = response.json()
    ids = []
    for voice in ("tu_van", "chuyen_gia"):
        result = client.post(
            f"/writing/groups/{group['id']}/variants", json={"voice": voice}, headers=HEADERS,
        )
        assert result.status_code == 201, result.text
        ids.append(result.json()["articleId"])
    return group, ids


def add_draft(store, article_id, title):
    content = {
        "draft": {
            "title": title, "h1": title, "meta": "Mô tả", "slug": "bai-viet",
            "focusKeyword": "thùng carton", "intro": "Mở bài.", "sections": [], "claims": [],
        },
        "faq": [], "incomplete": [], "links": [],
    }
    version_id = store.add_version(article_id, "draft", content, report(), "ai", "draft", "test")
    store.update_article(article_id, draft_version_id=version_id, status="draft")
    return version_id


def select(client, group, article_id, version_id, revision, confirm=False):
    return client.post(
        f"/writing/groups/{group['id']}/select",
        json={
            "articleId": article_id,
            "expectedVersionId": version_id,
            "expectedRevision": revision,
            "confirmUnapprove": confirm,
        },
        headers=HEADERS,
    )


def test_same_group_revision_allows_only_one_approval(client, store, be):
    group, (article_id, _) = make_group(client, store)
    version_id = add_draft(store, article_id, "Đúng bản")
    selected = select(client, group, article_id, version_id, 0)
    assert selected.status_code == 200
    revision = selected.json()["revision"]
    be.article_reports = [report()]
    body = {"draftVersionId": version_id, "expectedRevision": revision}

    first = client.post(f"/writing/articles/{article_id}/approve", json=body, headers=HEADERS)
    stale = client.post(f"/writing/articles/{article_id}/approve", json=body, headers=HEADERS)

    assert sorted([first.status_code, stale.status_code]) == [200, 409]


def test_group_approval_revision_uses_atomic_mongo_cas(client, store):
    group, (article_id, _) = make_group(client, store)
    version_id = add_draft(store, article_id, "Duyệt đồng thời")
    selected = select(client, group, article_id, version_id, 0)
    assert selected.status_code == 200
    revision = selected.json()["revision"]
    saved_report = store.get_version(version_id)["report"]
    repo = client.app.state.group_repository
    barrier = Barrier(2)

    def approve():
        barrier.wait()
        return repo.approve_article(article_id, version_id, revision, content_hash([]), content_hash(saved_report), "u")

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: approve(), range(2)))

    assert sorted(results) == [False, True]


def test_old_article_url_cannot_export_after_another_variant_is_selected(client, store, be):
    group, (article_a, article_b) = make_group(client, store)
    version_a = add_draft(store, article_a, "Bản A")
    version_b = add_draft(store, article_b, "Bản B")
    selected_a = select(client, group, article_a, version_a, 0)
    be.article_reports = [report()]
    approved = client.post(
        f"/writing/articles/{article_a}/approve",
        json={"draftVersionId": version_a, "expectedRevision": selected_a.json()["revision"]},
        headers=HEADERS,
    )
    assert approved.status_code == 200

    approved_group = client.get(f"/writing/groups/{group['id']}", headers=HEADERS).json()
    assert approved_group["revision"] > selected_a.json()["revision"]
    selected_b = select(client, group, article_b, version_b, approved_group["revision"], confirm=True)
    assert selected_b.status_code == 200
    assert client.get(f"/writing/articles/{article_a}/export", headers=HEADERS).status_code == 409


def test_late_completion_of_a_does_not_change_selected_b(client, store):
    group, (article_a, article_b) = make_group(client, store)
    version_a = add_draft(store, article_a, "Bản A")
    version_b = add_draft(store, article_b, "Bản B")
    selected = select(client, group, article_b, version_b, 0)
    assert selected.status_code == 200
    revision = selected.json()["revision"]

    add_draft(store, article_a, "Bản A hoàn tất muộn")

    current = client.get(f"/writing/groups/{group['id']}", headers=HEADERS).json()
    assert current["selectedArticleId"] == article_b
    assert current["revision"] == revision


def test_group_approval_rejects_p5_ineligible_facts(client, store, be):
    group, (article_id, _) = make_group(client, store)
    first_version = add_draft(store, article_id, "Có dữ kiện chưa chứng minh")
    old = store.get_version(first_version)
    old["content"]["draft"]["intro"] = "Sản phẩm chịu tải trọng 20 kg."
    version_id = store.add_version(article_id, "draft", old["content"], report(), "user", "Sửa dữ kiện", "u")
    store.update_article(article_id, draft_version_id=version_id, status="draft")
    selected = select(client, group, article_id, version_id, 0)
    assert selected.status_code == 200
    be.article_reports = [report()]

    approved = client.post(
        f"/writing/articles/{article_id}/approve",
        json={"draftVersionId": version_id, "expectedRevision": selected.json()["revision"]},
        headers=HEADERS,
    )

    assert approved.status_code == 409
    assert approved.json()["code"] == "INELIGIBLE"


def test_check_error_cannot_be_waived_for_group_approval(client, store, be):
    group, (article_id, _) = make_group(client, store)
    version_id = add_draft(store, article_id, "Bản có lỗi kiểm tra")
    finding = {"ruleId": "SYS-1", "level": "B", "message": "CHECK_ERROR: timeout", "quote": "timeout"}
    failed_report = {"ruleSetVersion": "v1", "passed": False, "findings": [finding]}
    store.update_article(article_id, skips=[{
        "ruleId": "SYS-1", "quote": "timeout", "draftVersionId": version_id, "reason": "Đã xem lỗi hệ thống",
    }])
    selected = select(client, group, article_id, version_id, 0)
    assert selected.status_code == 200
    be.article_reports = [failed_report]

    approved = client.post(
        f"/writing/articles/{article_id}/approve",
        json={"draftVersionId": version_id, "expectedRevision": selected.json()["revision"]},
        headers=HEADERS,
    )

    assert approved.status_code == 409
    assert approved.json()["code"] == "BLOCKED"


def test_group_approval_rejects_skips_changed_during_check(client, store, be):
    group, (article_id, _) = make_group(client, store)
    version_id = add_draft(store, article_id, "Dữ kiện ổn")
    selected = select(client, group, article_id, version_id, 0)
    assert selected.status_code == 200

    def change_skips_during_check(_body):
        store.update_article(article_id, skips=[{"ruleId": "WR-60", "reason": "Đổi trong lúc chấm"}])
        return report()

    be.check_article = change_skips_during_check
    approved = client.post(
        f"/writing/articles/{article_id}/approve",
        json={"draftVersionId": version_id, "expectedRevision": selected.json()["revision"]},
        headers=HEADERS,
    )

    assert approved.status_code == 409
    assert approved.json()["code"] == "NOT_LATEST"
