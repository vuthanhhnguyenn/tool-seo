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
