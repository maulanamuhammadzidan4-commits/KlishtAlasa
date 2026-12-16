import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.main import create_app

ALLOWED = "http://127.0.0.1:5173"


# ---------- error envelope ----------

def test_unknown_route_uses_error_envelope(client):
    r = client.get("/api/v1/nope")
    assert r.status_code == 404
    assert r.json() == {
        "error": {"code": "NOT_FOUND", "message": "The requested resource was not found."}
    }


def test_method_not_allowed_uses_error_envelope(client):
    r = client.delete("/api/v1/goals")
    assert r.status_code == 405
    assert r.json()["error"]["code"] == "METHOD_NOT_ALLOWED"
    assert "allow" in r.headers


def test_invalid_json_body_uses_error_envelope(client):
    r = client.post(
        "/api/v1/goals", content="{not json", headers={"Content-Type": "application/json"}
    )
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
    assert r.json()["error"]["details"] == [
        {"field": "body", "issue": "Request body is not valid JSON."}
    ]


def test_unhandled_error_is_generic_and_leak_free():
    app = create_app()

    @app.get("/boom")
    def boom():
        raise RuntimeError("secret internal detail /etc/passwd")

    r = TestClient(app, raise_server_exceptions=False).get("/boom")
    assert r.status_code == 500
    assert r.json() == {
        "error": {"code": "INTERNAL_ERROR", "message": "An unexpected error occurred."}
    }
    assert "secret" not in r.text and "Traceback" not in r.text


def test_health_still_matches_documented_path(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json()["data"]["status"] == "ok"
    assert client.get("/health").status_code == 404  # undocumented root path is not served


# ---------- CORS ----------

def test_cors_preflight_allows_frontend_origin(client):
    r = client.options(
        "/api/v1/goals",
        headers={
            "Origin": ALLOWED,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == ALLOWED  # echoed, never "*"
    assert "POST" in r.headers["access-control-allow-methods"]
    assert "access-control-allow-credentials" not in r.headers


def test_cors_preflight_allows_patch(client):
    r = client.options(
        "/api/v1/goals/x",
        headers={"Origin": ALLOWED, "Access-Control-Request-Method": "PATCH"},
    )
    assert r.status_code == 200
    assert "PATCH" in r.headers["access-control-allow-methods"]


def test_cors_actual_request_has_allow_origin_header(client):
    r = client.get("/api/v1/goals", headers={"Origin": ALLOWED})
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == ALLOWED


@pytest.mark.parametrize(
    "origin", ["http://evil.example", "http://localhost:5173", "http://127.0.0.1:5174", "null"]
)
def test_cors_rejects_other_origins(client, origin):
    pre = client.options(
        "/api/v1/goals",
        headers={"Origin": origin, "Access-Control-Request-Method": "POST"},
    )
    assert pre.status_code == 400
    assert "access-control-allow-origin" not in pre.headers
    simple = client.get("/api/v1/goals", headers={"Origin": origin})
    assert "access-control-allow-origin" not in simple.headers


def test_cors_wildcard_origin_is_rejected_by_settings():
    with pytest.raises(ValidationError):
        Settings(cors_allowed_origins=["*"])


def test_cors_origins_configurable_via_env(monkeypatch):
    monkeypatch.setenv("KLISHTALASA_CORS_ALLOWED_ORIGINS", '["http://127.0.0.1:4000/"]')
    assert Settings().cors_allowed_origins == ["http://127.0.0.1:4000"]


def test_cors_default_is_only_local_frontend():
    assert Settings().cors_allowed_origins == [ALLOWED]
