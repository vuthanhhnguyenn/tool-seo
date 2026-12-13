import pytest
from fakes import KEY, FakeBe, FakeLlm
from fastapi.testclient import TestClient

from writer.config import Settings
from writer.main import create_app
from writer.store import Store


@pytest.fixture
def settings(tmp_path):
    # Tài liệu sản phẩm giả trong thư mục tạm, không đụng tới data/knowledge thật.
    knowledge = tmp_path / "knowledge"
    knowledge.mkdir()
    (knowledge / "hop-carton.md").write_text("Từ khóa: thùng carton, hộp carton\nHộp carton 3 lớp.", encoding="utf-8")
    # Một luồng cho chắc thứ tự: FakeLlm trả lời theo thứ tự gọi.
    return Settings(_env_file=None, api_key=KEY, database_path=str(tmp_path / "w.db"), writer_concurrency=1,
                    knowledge_dir=str(knowledge), writer_refine=False)


@pytest.fixture
def store(settings):
    return Store(settings.database_path)


@pytest.fixture
def be():
    return FakeBe()


@pytest.fixture
def llm():
    return FakeLlm()


@pytest.fixture
def client(settings, store, be, llm):
    return TestClient(create_app(settings, store, be, llm))
