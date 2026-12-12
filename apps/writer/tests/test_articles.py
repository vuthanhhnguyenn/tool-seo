"""Route bài viết: tạo bài mang facts và competitorRunId, sửa sau khi tạo."""

from fakes import HEADERS


def test_facts_saved_and_returned(client):
    made = client.post(
        "/writing/articles",
        json={
            "focusKeyword": "thùng carton", "groupId": 36,
            "facts": "Hupuna giao hàng trong 2 ngày", "competitorRunId": 7,
        },
        headers=HEADERS,
    ).json()
    assert made["facts"] == "Hupuna giao hàng trong 2 ngày"
    assert made["competitorRunId"] == 7

    changed = client.put(
        f"/writing/articles/{made['id']}/facts",
        json={"facts": "Đổi trả trong 7 ngày", "competitorRunId": None},
        headers=HEADERS,
    ).json()
    assert (changed["facts"], changed["competitorRunId"]) == ("Đổi trả trong 7 ngày", None)

    assert client.put("/writing/articles/999/facts", json={"facts": "x"}, headers=HEADERS).status_code == 404
    assert client.put(f"/writing/articles/{made['id']}/facts", json={"facts": "x" * 2001},
                      headers=HEADERS).status_code == 422


def test_duplicate_keeps_facts_and_competitor_run(client):
    made = client.post(
        "/writing/articles",
        json={"focusKeyword": "thùng carton", "groupId": 36, "facts": "Giao trong 2 ngày", "competitorRunId": 7},
        headers=HEADERS,
    ).json()
    copy = client.post(f"/writing/articles/{made['id']}/duplicate", headers=HEADERS).json()
    assert (copy["facts"], copy["competitorRunId"]) == ("Giao trong 2 ngày", 7)


def _create(client, **extra):
    return client.post("/writing/articles", json={"focusKeyword": "thùng carton", "groupId": 36, **extra}, headers=HEADERS)


def test_several_intents_are_saved_in_order(client):
    made = _create(client, intents=["commercial", "transactional"], intentLayout="mixed").json()
    assert made["intents"] == ["commercial", "transactional"]
    assert (made["intent"], made["intentLayout"]) == ("commercial", "mixed")
    again = client.get(f"/writing/articles/{made['id']}", headers=HEADERS).json()
    assert (again["intents"], again["intentLayout"]) == (["commercial", "transactional"], "mixed")


def test_old_body_with_only_intent_still_works(client):
    made = _create(client, intent="informational").json()
    assert (made["intents"], made["intent"], made["intentLayout"]) == (["informational"], "informational", "blocks")


def test_research_mode_round_trips_independently_of_page_type(client):
    made = _create(client, pageType="product", researchMode=True).json()
    assert (made["pageType"], made["researchMode"]) == ("product", True)
    copy = client.post(f"/writing/articles/{made['id']}/duplicate", headers=HEADERS).json()
    assert (copy["pageType"], copy["researchMode"]) == ("product", True)


def test_the_main_intent_is_the_first_of_the_list(client):
    made = _create(client, intent="informational", intents=["transactional", "informational"]).json()
    assert (made["intent"], made["intents"]) == ("transactional", ["transactional", "informational"])


def test_bad_intent_lists_are_refused(client):
    for bad in (["commercial", "commercial"], [], ["informational", "commercial", "transactional", "navigational"]):
        response = _create(client, intents=bad)
        assert response.status_code == 422, bad
    assert client.get("/writing/articles", headers=HEADERS).json() == []


def test_duplicate_keeps_the_intents_and_layout(client):
    made = _create(client, intents=["commercial", "transactional"], intentLayout="mixed").json()
    copy = client.post(f"/writing/articles/{made['id']}/duplicate", headers=HEADERS).json()
    assert (copy["intents"], copy["intentLayout"]) == (["commercial", "transactional"], "mixed")


def test_type_and_research_flag_can_change_after_creation(client):
    made = _create(client).json()
    changed = client.put(
        f"/writing/articles/{made['id']}/type",
        json={"pageType": "product", "researchMode": True},
        headers=HEADERS,
    ).json()
    assert (changed["pageType"], changed["researchMode"]) == ("product", True)
    again = client.get(f"/writing/articles/{made['id']}", headers=HEADERS).json()
    assert (again["pageType"], again["researchMode"]) == ("product", True)


def test_type_change_refuses_unknown_types_and_missing_articles(client):
    made = _create(client).json()
    bad = client.put(f"/writing/articles/{made['id']}/type", json={"pageType": "research", "researchMode": False}, headers=HEADERS)
    assert bad.status_code == 422
    missing = client.put("/writing/articles/9999/type", json={"pageType": "blog", "researchMode": False}, headers=HEADERS)
    assert missing.status_code == 404
