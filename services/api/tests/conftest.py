import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings, get_settings
from app.db.session import Base, create_db_engine, get_db, get_session_factory
from app.main import app


@pytest.fixture
def client(tmp_path):
    """TestClient backed by an isolated, per-test SQLite database."""
    engine = create_db_engine(f"sqlite:///{tmp_path / 'test.db'}")
    Base.metadata.create_all(engine)
    testing_session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    def override_get_db():
        with testing_session() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    # Background tasks (source processing) must use the same isolated database.
    app.dependency_overrides[get_session_factory] = lambda: testing_session
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
    engine.dispose()


@pytest.fixture
def make_goal(client):
    def _make(**overrides):
        payload = {"title": "Goal", "category": "mathematics", **overrides}
        response = client.post("/api/v1/goals", json=payload)
        assert response.status_code == 201, response.text
        return response.json()["data"]

    return _make


EXTENSION_TOKEN = "t" * 16 + "T" * 16 + "0123456789"  # 42 chars; test-only value


@pytest.fixture
def ext_client(client):
    """Client as the extension sees the API: loopback Host + configured token."""
    settings = Settings(extension_token=EXTENSION_TOKEN, _env_file=None)
    app.dependency_overrides[get_settings] = lambda: settings
    client.base_url = "http://127.0.0.1:8000"
    return client


@pytest.fixture
def unconfigured_ext_client(client):
    """Client with extension ingestion explicitly disabled."""
    settings = Settings(extension_token=None, _env_file=None)
    app.dependency_overrides[get_settings] = lambda: settings
    client.base_url = "http://127.0.0.1:8000"
    return client


@pytest.fixture
def auth():
    return {"Authorization": f"Bearer {EXTENSION_TOKEN}"}


@pytest.fixture
def ai(client, tmp_path):
    """AI enabled with scripted fake providers. No network, no real keys."""
    from app.ai.factory import get_provider_factory
    from tests.ai_fakes import FakeProviders

    settings = Settings(
        ai_enabled=True,
        groq_api_key="test-groq",
        gemini_api_key="test-gemini",
        sources_dir=str(tmp_path / "sources"),
        _env_file=None,
    )
    fakes = FakeProviders(settings)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_provider_factory] = lambda: fakes
    return fakes
