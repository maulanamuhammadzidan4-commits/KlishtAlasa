"""Extension Origin policy, CORS interaction, and concurrent-ingestion safety."""

import threading
from types import SimpleNamespace
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings, get_settings
from app.core.errors import ConflictError
from app.db.session import Base, create_db_engine
from app.main import app
from app.models.activity import ActivityEvent, ClassificationSource
from app.schemas.activity import ActivityEventIn
from app.services import activities as activity_service
from app.services import domain_overrides as override_service

INGEST = "/api/v1/extension/activity-events"
FIREFOX_ORIGIN = "moz-extension://3f1c2a9e-5b7d-4c1e-9a2b-0d4e6f8a1b23"  # example UUID
CHROME_ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop"  # example 32-char id
T0 = datetime(2026, 12, 16, 9, 0, 0, tzinfo=timezone.utc)


def body(**overrides):
    event = {
        "event_id": str(uuid4()),
        "browser": "firefox",
        "domain": "example.org",
        "started_at": "2026-12-16T09:00:00Z",
        "ended_at": "2026-12-16T09:10:00Z",
    }
    event.update(overrides)
    return {"events": [event]}


@pytest.fixture
def origin_client(client, auth):
    """Explicit test allowlist containing one Firefox and one Chrome extension origin."""
    token = auth["Authorization"].split(" ", 1)[1]
    settings = Settings(
        extension_token=token,
        extension_allowed_origins=[FIREFOX_ORIGIN, CHROME_ORIGIN],
        _env_file=None,
    )
    app.dependency_overrides[get_settings] = lambda: settings
    client.base_url = "http://127.0.0.1:8000"
    return client


# ---------------- Origin policy ----------------

def test_production_default_allowlist_is_empty_and_loopback_only():
    defaults = Settings(_env_file=None)
    assert defaults.extension_allowed_origins == []
    assert defaults.extension_allowed_hosts == ["127.0.0.1", "localhost", "[::1]"]
    assert defaults.extension_token is None


@pytest.mark.parametrize("origin", [FIREFOX_ORIGIN, CHROME_ORIGIN])
def test_valid_token_with_allowlisted_extension_origin_is_accepted(origin_client, auth, origin):
    r = origin_client.post(INGEST, json=body(), headers={**auth, "Origin": origin})
    assert r.status_code == 200, r.text
    assert r.json()["data"]["accepted"] == 1


def test_allowlisted_origin_without_token_is_still_401(origin_client):
    r = origin_client.post(INGEST, json=body(), headers={"Origin": FIREFOX_ORIGIN})
    assert r.status_code == 401


@pytest.mark.parametrize(
    "origin",
    [
        "moz-extension://00000000-0000-0000-0000-000000000000",  # other Firefox install
        "chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba",  # other Chrome extension
        "https://evil.example.com",
        "http://127.0.0.1:5173",  # the web frontend origin is not an extension
        "http://127.0.0.1:8000",
    ],
)
def test_non_allowlisted_origin_is_rejected(origin_client, auth, origin):
    r = origin_client.post(INGEST, json=body(), headers={**auth, "Origin": origin})
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "FORBIDDEN"


@pytest.mark.parametrize(
    "origin",
    [
        "",  # empty
        "null",  # sandboxed / opaque origins
        "moz-extension://",  # missing id
        "moz-extension",  # no scheme separator
        FIREFOX_ORIGIN + "/",  # trailing slash: browsers never send this
        FIREFOX_ORIGIN + "/background.js",  # path
        FIREFOX_ORIGIN.upper(),  # case differs
        "*",
    ],
)
def test_empty_or_malformed_origin_is_rejected(origin_client, auth, origin):
    r = origin_client.post(INGEST, json=body(), headers={**auth, "Origin": origin})
    assert r.status_code == 403, repr(origin)
    assert origin_client.get("/api/v1/activities").json()["meta"]["total"] == 0


def test_missing_origin_follows_documented_policy(origin_client, auth):
    # Documented: no Origin header (curl, scripts, some non-browser clients) is
    # accepted when Host and token are valid; the token remains mandatory.
    assert origin_client.post(INGEST, json=body(), headers=auth).status_code == 200
    assert origin_client.post(INGEST, json=body()).status_code == 401


def test_empty_allowlist_rejects_every_browser_origin(ext_client, auth):
    # Default (production) policy: ext_client uses an empty origin allowlist.
    for origin in (FIREFOX_ORIGIN, CHROME_ORIGIN):
        r = ext_client.post(INGEST, json=body(), headers={**auth, "Origin": origin})
        assert r.status_code == 403


def test_wildcard_extension_origin_is_refused_at_startup():
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        Settings(extension_allowed_origins=["moz-extension://*"], _env_file=None)


# ---------------- CORS interaction (no CORS change is required or made) ----------------

def test_cors_preflight_from_extension_origin_is_not_granted(origin_client):
    """CORS stays restricted to the web frontend origin and Accept/Content-Type.

    Extension background contexts with matching host permissions are exempt from
    CORS in Firefox and Chrome, so they do not need these headers. If CORS were
    widened for extension origins, it would not be authentication anyway.
    """
    r = origin_client.options(
        INGEST,
        headers={
            "Origin": FIREFOX_ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert "access-control-allow-origin" not in r.headers
    assert r.status_code == 400  # Starlette CORS rejects a disallowed preflight


def test_frontend_cors_headers_unchanged(origin_client):
    r = origin_client.options(
        "/api/v1/goals",
        headers={
            "Origin": "http://127.0.0.1:5173",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == "http://127.0.0.1:5173"
    allowed = r.headers["access-control-allow-headers"].lower()
    assert "authorization" not in allowed and "*" not in allowed


def test_content_script_style_request_is_rejected(origin_client, auth):
    # A content script runs with the visited page's origin and is subject to CORS;
    # even holding the token it is rejected by the Origin allowlist.
    r = origin_client.post(
        INGEST, json=body(), headers={**auth, "Origin": "https://some-visited-site.example"}
    )
    assert r.status_code == 403


# ---------------- concurrent duplicate ingestion ----------------

@pytest.fixture
def two_sessions(tmp_path):
    engine = create_db_engine(f"sqlite:///{tmp_path / 'race.db'}")
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    a, b = factory(), factory()
    yield factory, a, b
    a.close()
    b.close()
    engine.dispose()


def make_event(event_id=None, domain="example.org", minutes=10):
    return ActivityEventIn(
        event_id=event_id or uuid4(),
        browser="firefox",
        domain=domain,
        started_at=T0.isoformat(),
        ended_at=(T0 + timedelta(minutes=minutes)).isoformat(),
    )


def row_count(session):
    return session.scalar(select(func.count()).select_from(ActivityEvent))


def stale_first_lookup(session):
    """Make the session's first existence lookup return nothing: the race window
    where another request commits the same event_id after our SELECT."""
    real = session.scalars
    calls = {"n": 0}

    def scalars(*args, **kwargs):
        calls["n"] += 1
        if calls["n"] == 1:
            return []
        return real(*args, **kwargs)

    session.scalars = scalars
    return calls


def test_race_identical_payload_resolves_to_duplicate(two_sessions):
    _, a, b = two_sessions
    event = make_event()
    assert activity_service.ingest_events(b, [event]).accepted == 1

    calls = stale_first_lookup(a)
    result = activity_service.ingest_events(a, [event])

    assert calls["n"] == 2  # unique violation happened, then exactly one retry
    assert (result.accepted, result.duplicates) == (0, 1)
    assert row_count(b) == 1


def test_race_conflicting_payload_resolves_to_conflict(two_sessions):
    _, a, b = two_sessions
    event = make_event()
    activity_service.ingest_events(b, [event])

    stale_first_lookup(a)
    different = make_event(event_id=event.event_id, domain="other.org")
    with pytest.raises(ConflictError):
        activity_service.ingest_events(a, [different])
    assert row_count(b) == 1
    assert b.scalar(select(ActivityEvent.domain)) == "example.org"


def test_race_in_mixed_batch_is_atomic(two_sessions):
    _, a, b = two_sessions
    shared = make_event()
    activity_service.ingest_events(b, [shared])

    stale_first_lookup(a)
    fresh = make_event(domain="fresh.org")
    result = activity_service.ingest_events(a, [fresh, shared])
    assert (result.accepted, result.duplicates) == (1, 1)
    assert row_count(b) == 2


def test_unrelated_integrity_error_is_not_retried_or_swallowed(two_sessions, monkeypatch):
    _, a, _ = two_sessions
    calls = {"n": 0}

    def bad_classifier(domain):
        calls["n"] += 1
        # Violates the category CHECK constraint (mimics the service's enum return shape).
        return SimpleNamespace(value="not-a-category"), ClassificationSource.RULE

    monkeypatch.setattr(override_service, "classify_domain", bad_classifier)
    with pytest.raises(IntegrityError):
        activity_service.ingest_events(a, [make_event()])
    assert calls["n"] == 1  # no retry
    assert row_count(a) == 0  # nothing stored, no phantom success


def test_only_event_id_unique_violations_are_retryable():
    check = activity_service._is_event_id_unique_violation
    unique_event = IntegrityError("s", {}, Exception("UNIQUE constraint failed: activity_events.event_id"))
    unique_pk = IntegrityError("s", {}, Exception("UNIQUE constraint failed: activity_events.id"))
    check_fail = IntegrityError("s", {}, Exception("CHECK constraint failed: ck_activity_events_category_valid"))
    not_null = IntegrityError("s", {}, Exception("NOT NULL constraint failed: activity_events.event_id"))
    pg_style = IntegrityError("s", {}, Exception('duplicate key value violates unique constraint "ix_activity_events_event_id"'))
    assert check(unique_event) and check(pg_style)
    assert not check(unique_pk) and not check(check_fail) and not check(not_null)


def test_threaded_duplicate_ingestion_creates_one_row(two_sessions):
    factory, _, verify = two_sessions
    event = make_event()
    workers = 6
    barrier = threading.Barrier(workers)
    results, errors = [], []

    def worker():
        session = factory()
        try:
            barrier.wait()
            results.append(activity_service.ingest_events(session, [event]))
        except Exception as exc:  # noqa: BLE001 - surfaced by the assertion below
            errors.append(exc)
        finally:
            session.close()

    threads = [threading.Thread(target=worker) for _ in range(workers)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert not errors, errors
    assert row_count(verify) == 1
    assert sum(r.accepted for r in results) == 1
    assert sum(r.duplicates for r in results) == workers - 1
