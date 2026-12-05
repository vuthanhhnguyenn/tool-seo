from conftest import KEY


def test_rejects_missing_or_wrong_key(client):
    assert client.get("/writing/health").status_code == 401
    assert client.get("/writing/health", headers={"x-internal-key": "x" * 32}).status_code == 401
    assert client.get("/writing/health", headers={"x-internal-key": KEY}).json() == {"status": "ok"}
