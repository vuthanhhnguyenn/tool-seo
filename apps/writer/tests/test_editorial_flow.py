"""Hồi quy dàn ý chung, so sánh giọng và duyệt trước khi xuất."""

import pytest

from fakes import HEADERS, outline, report
from test_group_approval import add_draft, select
from writer.research_service import build_topic_snapshot


@pytest.mark.parametrize("keywords", [
    ("thùng carton 3 lớp và 5 lớp",),
    ("thùng carton 3 lớp và 5 lớp", "màng PE quấn pallet"),
])
def test_only_the_selected_voice_of_each_topic_can_be_exported(client, store, keywords):
    article_ids = set()
    snapshot_ids = set()
    for keyword in keywords:
        plan = outline(keyword)
        for section in plan["sections"]:
            section["sourceIds"] = []
        snapshot = build_topic_snapshot(
            {"focusKeyword": keyword, "intent": "commercial", "pageType": "blog"},
            {"outline": plan, "chosenTitle": 0, "brief": {"intent": "commercial", "pageType": "blog"}},
            [],
        )
        response = client.post("/writing/groups", json={"batchId": "editorial-flow", "snapshot": snapshot}, headers=HEADERS)
        assert response.status_code == 201, response.text
        group = response.json()
        snapshot_ids.add(group["snapshotId"])
        variants = []
        for voice in ("tu_van", "chuyen_gia"):
            created = client.post(f"/writing/groups/{group['id']}/variants", json={"voice": voice}, headers=HEADERS)
            assert created.status_code == 201, created.text
            article_id = created.json()["articleId"]
            article_ids.add(article_id)
            article = store.get_article(article_id)
            frozen = store.get_version(article["outline_version_id"])["content"]["snapshot"]
            assert frozen["snapshotId"] == group["snapshotId"]
            variants.append((article_id, add_draft(store, article_id, keyword)))

        (first_id, _), (chosen_id, version_id) = variants
        selected = select(client, group, chosen_id, version_id, group["revision"])
        assert selected.status_code == 200, selected.text
        approved = client.post(
            f"/writing/articles/{chosen_id}/approve",
            json={"draftVersionId": version_id, "expectedRevision": selected.json()["revision"]},
            headers=HEADERS,
        )
        assert approved.status_code == 200, approved.text
        add_draft(store, first_id, "Bản kia về muộn")
        assert client.get(f"/writing/articles/{first_id}/export", headers=HEADERS).status_code == 409
        exported = client.get(f"/writing/articles/{chosen_id}/export", headers=HEADERS)
        assert exported.status_code == 200, exported.text
        package = exported.json()
        assert package["title"] == package["h1"] == keyword
        assert package["meta"] == "Mô tả"
        assert "Mở bài." in package["html"]

        draft = store.get_version(version_id)["content"]
        edited = client.put(f"/writing/articles/{chosen_id}/draft", json={
            **draft, "draft": {**draft["draft"], "intro": "Mở bài đã sửa tay."},
        }, headers=HEADERS)
        assert edited.status_code == 200, edited.text
        assert client.get(f"/writing/articles/{chosen_id}/export", headers=HEADERS).status_code == 409

    assert len(article_ids) == len(keywords) * 2
    assert len(snapshot_ids) == len(keywords)
