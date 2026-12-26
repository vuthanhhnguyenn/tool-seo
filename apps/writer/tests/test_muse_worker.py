import base64
import importlib.util
import threading
import time
from datetime import datetime
from io import BytesIO
from pathlib import Path

import mongomock
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from tests.fakes import HEADERS, KEY
from writer.config import Settings
from writer.errors import ApiError
from writer.images.config import ImageSettings
from writer.images.muse_worker import MuseJobs
from writer.main import create_app
from writer.store import Store

out = BytesIO()
Image.new("RGB", (300, 200), "white").save(out, format="PNG")
PNG = out.getvalue()
WORKER = {"authorization": "Bearer w"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr("writer.images.service.ImageService.image_dir", tmp_path)
    app = create_app(Settings(_env_file=None, api_key=KEY), Store(mongomock.MongoClient().db), object(), object())
    app.state.image_settings = ImageSettings(_env_file=None, text_image_provider="muse_worker",
                                             image_provider="muse_worker", muse_worker_key="w")
    return TestClient(app)


def test_the_computer_draws_what_the_web_asks_for(client):
    assert client.get("/images/muse-status", headers=HEADERS).json()["status"] == "disconnected"
    assert client.post("/images/generate", headers=HEADERS, json={"prompt": "a box"}).status_code == 503
    assert client.post("/images/worker/claim", headers=WORKER, json={"ready": True}).json() == {}
    assert client.get("/images/muse-status", headers=HEADERS).json()["status"] == "ready"

    answer = []
    asking = threading.Thread(target=lambda: answer.append(
        client.post("/images/generate", headers=HEADERS, json={"prompt": "a box"})))
    asking.start()
    job = {}
    for _ in range(100):
        job = client.post("/images/worker/claim", headers=WORKER, json={"ready": True}).json()
        if job:
            break
        time.sleep(0.05)
    assert "a box" in job["prompt"] and job["reference"] is None
    sent = client.post(f"/images/worker/{job['id']}/result", headers=WORKER,
                       json={"dataBase64": base64.b64encode(PNG).decode()})
    assert sent.json() == {"kept": True}
    asking.join(10)
    assert answer[0].status_code == 200 and answer[0].json()["mime"] == "image/png"


@pytest.mark.parametrize("headers", [{}, {"authorization": "Bearer x"}, HEADERS])
def test_only_the_computer_may_take_jobs(client, headers):
    assert client.post("/images/worker/claim", headers=headers, json={"ready": True}).status_code == 401
    client.app.state.image_settings.muse_worker_key = ""
    assert client.post("/images/worker/claim", headers={"authorization": "Bearer "}, json={"ready": True}).status_code == 401


def test_refuses_what_is_not_a_picture(client):
    sent = client.post("/images/worker/x/result", headers=WORKER, json={"dataBase64": base64.b64encode(b"<html>").decode()})
    assert sent.status_code == 400


def test_a_busy_computer_is_still_on_but_takes_nothing():
    jobs = MuseJobs(mongomock.MongoClient().db)
    jobs.jobs.insert_one({"_id": "1", "state": "waiting", "created": time.time()})
    assert jobs.claim(True, busy=True) is None and jobs.status()["status"] == "ready"
    assert jobs.claim(True)["_id"] == "1"


def test_gives_up_and_drops_a_late_picture():
    jobs = MuseJobs(mongomock.MongoClient().db)
    jobs.claim(True)
    with pytest.raises(ApiError, match="quá lâu"):
        jobs.generate("a box", wait=0.05, pause=0.02)
    assert jobs.claim(True) is None and jobs.finish("gone", PNG, None) is False


def test_says_when_muse2api_is_not_ready():
    jobs = MuseJobs(mongomock.MongoClient().db)
    jobs.claim(False)
    with pytest.raises(ApiError, match="muse2api chưa sẵn sàng"):
        jobs.generate("a box")


def test_worker_script_keeps_office_hours():
    path = Path(__file__).resolve().parents[3] / "scripts" / "muse-worker" / "muse_worker.py"
    spec = importlib.util.spec_from_file_location("muse_worker_script", path)
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    assert script.is_open(False, datetime(2026, 12, 26, 18, 59))
    assert not script.is_open(False, datetime(2026, 12, 26, 19, 0))
    assert not script.is_open(False, datetime(2026, 12, 27, 10, 0))
    assert script.is_open(True, datetime(2026, 12, 27, 3, 0))
