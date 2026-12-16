import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.db.session import Base, create_db_engine, get_db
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
