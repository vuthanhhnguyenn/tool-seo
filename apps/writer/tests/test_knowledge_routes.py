from fastapi.testclient import TestClient

from writer.knowledge import load_knowledge


def test_knowledge_crud_round_trip(client: TestClient, settings):
    headers = {"x-internal-key": settings.api_key}
    # Initial seeded doc from conftest fixture
    listed = client.get("/writing/knowledge", headers=headers)
    assert listed.status_code == 200
    assert any(item["slug"] == "hop-carton" for item in listed.json()["items"])

    # Create a new knowledge document
    saved = client.put(
        "/writing/knowledge/tui-giay-test",
        headers=headers,
        json={
            "keywords": ["túi giấy", " túi kraft ", "Túi Giấy"],
            "body": "# Túi giấy Hupuna\nGiấy Kraft 120 và Ivory 250.",
        },
    )
    assert saved.status_code == 200
    doc = saved.json()
    assert doc["slug"] == "tui-giay-test"
    assert doc["keywords"] == ["túi giấy", "túi kraft"]
    assert "Kraft 120" in doc["body"]

    # Immediately matched by writer's load_knowledge()
    matched = load_knowledge(settings.knowledge_dir, ["túi giấy đựng quà tết"])
    assert any(item["name"] == "tui-giay-test" for item in matched)

    # Delete the created document
    deleted = client.delete("/writing/knowledge/tui-giay-test", headers=headers)
    assert deleted.status_code == 200
    assert deleted.json() == {"deleted": "tui-giay-test"}

    # Deleting again returns 404
    missing = client.delete("/writing/knowledge/tui-giay-test", headers=headers)
    assert missing.status_code == 404


def test_knowledge_rejects_invalid_slugs(client: TestClient, settings):
    headers = {"x-internal-key": settings.api_key}
    bad = client.put(
        "/writing/knowledge/Bad_Slug!",
        headers=headers,
        json={"keywords": ["test"], "body": "content"},
    )
    assert bad.status_code == 400
    assert bad.json()["code"] == "INVALID_SLUG"
