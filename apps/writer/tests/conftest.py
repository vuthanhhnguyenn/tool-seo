import pytest
from fastapi.testclient import TestClient

from writer.config import Settings
from writer.main import create_app
from writer.store import Store

KEY = "k" * 32


@pytest.fixture
def settings(tmp_path):
    return Settings(_env_file=None, api_key=KEY, database_path=str(tmp_path / "w.db"))


@pytest.fixture
def store(settings):
    return Store(settings.database_path)


@pytest.fixture
def client(settings, store):
    return TestClient(create_app(settings, store))
