from fakes import HEADERS, outline

from writer.research_service import build_topic_snapshot


def prepared_snapshot():
    topic = {
        "focusKeyword": "thùng carton",
        "secondaryKeywords": ["hộp carton"],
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


def create_group(client):
    response = client.post(
        "/writing/groups",
        json={"batchId": "batch-test", "snapshot": prepared_snapshot()},
        headers=HEADERS,
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_same_voice_reuses_variant_and_other_voice_gets_own_article(client, store):
    group = create_group(client)
    first = client.post(
        f"/writing/groups/{group['id']}/variants",
        json={"voice": "tu_van"}, headers=HEADERS,
    )
    repeated = client.post(
        f"/writing/groups/{group['id']}/variants",
        json={"voice": "tu_van"}, headers=HEADERS,
    )
    second = client.post(
        f"/writing/groups/{group['id']}/variants",
        json={"voice": "chuyen_gia"}, headers=HEADERS,
    )

    assert first.status_code == repeated.status_code == second.status_code == 201
    assert first.json()["articleId"] == repeated.json()["articleId"]
    assert second.json()["articleId"] != first.json()["articleId"]
    details = client.get(f"/writing/groups/{group['id']}", headers=HEADERS).json()
    assert len(details["variants"]) == 2
    assert client.get(f"/writing/articles/{first.json()['articleId']}", headers=HEADERS).status_code == 200


def test_legacy_article_without_group_still_opens(client):
    response = client.post(
        "/writing/articles", json={"focusKeyword": "bài cũ", "groupId": 36}, headers=HEADERS,
    )
    article_id = response.json()["id"]
    assert client.get(f"/writing/articles/{article_id}", headers=HEADERS).status_code == 200
    assert client.delete(f"/writing/articles/{article_id}", headers=HEADERS).status_code == 204


def test_grouped_article_cannot_be_deleted_until_group_aware_removal_exists(client):
    group = create_group(client)
    result = client.post(
        f"/writing/groups/{group['id']}/variants", json={"voice": "tu_van"}, headers=HEADERS,
    )
    article_id = result.json()["articleId"]

    deleted = client.delete(f"/writing/articles/{article_id}", headers=HEADERS)

    assert deleted.status_code == 409
    assert client.get(f"/writing/articles/{article_id}", headers=HEADERS).status_code == 200
