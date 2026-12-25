import mongomock
import pytest
from fakes import KEY, FakeBe, FakeLlm
from fastapi.testclient import TestClient

from writer.config import Settings
from writer.main import create_app
from writer.store import Store


@pytest.fixture(autouse=True)
def no_outside_pages(monkeypatch):
    """Tests never reach the web; one that needs a page replaces this."""
    monkeypatch.setattr("writer.outside._get", lambda url, params=None: None)


@pytest.fixture(autouse=True)
def only_planned_sections(request, monkeypatch):
    """Tests count the sections they plan; the added conclusion is tested in test_reading.py."""
    if request.module.__name__ != "test_reading":
        monkeypatch.setattr("writer.outline_service.ensure_conclusion", lambda *args: None)


@pytest.fixture
def settings(tmp_path):
    # Tài liệu sản phẩm giả trong thư mục tạm, không đụng tới data/knowledge thật.
    knowledge = tmp_path / "knowledge"
    knowledge.mkdir()
    (knowledge / "hop-carton.md").write_text("Từ khóa: thùng carton, hộp carton\nHộp carton 3 lớp.", encoding="utf-8")
    # Một luồng cho chắc thứ tự: FakeLlm trả lời theo thứ tự gọi.
    settings = Settings(_env_file=None, api_key=KEY, writer_concurrency=1,
                        knowledge_dir=str(knowledge), writer_refine=False)
    settings.external_links = "[]"  # Tests name their own outside pages.
    return settings


@pytest.fixture
def store():
    return Store(mongomock.MongoClient().db)


@pytest.fixture
def be():
    return FakeBe()


@pytest.fixture
def llm():
    return FakeLlm()


@pytest.fixture
def client(settings, store, be, llm):
    return TestClient(create_app(settings, store, be, llm))
