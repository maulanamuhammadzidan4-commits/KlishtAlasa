from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

INGEST = "/api/v1/extension/activity-events"
ACTIVITIES = "/api/v1/activities"
SUMMARY = "/api/v1/activities/summary"

T0 = datetime(2026, 12, 16, 9, 0, 0, tzinfo=timezone.utc)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def ev(domain="example.org", start=T0, minutes=12, **overrides):
    body = {
        "event_id": str(uuid4()),
        "browser": "firefox",
        "domain": domain,
        "started_at": iso(start),
        "ended_at": iso(start + timedelta(minutes=minutes)),
    }
    body.update(overrides)
    return body


@pytest.fixture
def ingest(ext_client, auth):
    def _ingest(*events, expected=200):
        r = ext_client.post(INGEST, json={"events": list(events)}, headers=auth)
        assert r.status_code == expected, r.text
        return r.json()

    return _ingest


def first_error_fields(r):
    return {d["field"] for d in r.json()["error"]["details"]}


# ---------------- authentication ----------------

def test_missing_token_is_401(ext_client):
    r = ext_client.post(INGEST, json={"events": [ev()]})
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "UNAUTHENTICATED"
    assert r.headers["www-authenticate"] == "Bearer"


@pytest.mark.parametrize("header", ["Bearer wrong-token-value", "Bearer ", "Basic abc", "Bearer"])
def test_invalid_token_is_401(ext_client, header):
    r = ext_client.post(INGEST, json={"events": [ev()]}, headers={"Authorization": header})
    assert r.status_code == 401


def test_valid_token_is_accepted(ext_client, auth):
    r = ext_client.post(INGEST, json={"events": [ev()]}, headers=auth)
    assert r.status_code == 200


def test_unconfigured_token_disables_ingestion(client, auth):
    # Default settings: no token configured -> deny, never open.
    client.base_url = "http://127.0.0.1:8000"
    r = client.post(INGEST, json={"events": [ev()]}, headers=auth)
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "SERVICE_UNAVAILABLE"


def test_disallowed_host_is_403(ext_client, auth):
    r = ext_client.post(
        INGEST, json={"events": [ev()]}, headers={**auth, "Host": "evil.example.com"}
    )
    assert r.status_code == 403


def test_disallowed_origin_is_403_even_with_valid_token(ext_client, auth):
    r = ext_client.post(
        INGEST, json={"events": [ev()]}, headers={**auth, "Origin": "https://evil.example.com"}
    )
    assert r.status_code == 403


def test_frontend_origin_cannot_use_extension_endpoint(ext_client, auth):
    r = ext_client.post(
        INGEST, json={"events": [ev()]}, headers={**auth, "Origin": "http://127.0.0.1:5173"}
    )
    assert r.status_code == 403


def test_secret_never_appears_in_responses(ext_client, auth):
    EXTENSION_TOKEN = auth["Authorization"].split(" ", 1)[1]
    for headers in ({}, {"Authorization": "Bearer nope"}, auth):
        r = ext_client.post(INGEST, json={"events": [ev()]}, headers=headers)
        assert EXTENSION_TOKEN not in r.text


def test_short_token_rejected_at_settings_level():
    from pydantic import ValidationError

    from app.core.config import Settings

    with pytest.raises(ValidationError):
        Settings(extension_token="too-short", _env_file=None)
    assert Settings(extension_token="   ", _env_file=None).extension_token is None


def test_token_not_in_settings_repr(auth):
    from app.core.config import Settings

    EXTENSION_TOKEN = auth["Authorization"].split(" ", 1)[1]
    assert EXTENSION_TOKEN not in repr(Settings(extension_token=EXTENSION_TOKEN, _env_file=None))


def test_history_endpoints_do_not_require_extension_token(ext_client):
    # Documented: user-facing reads are separate from the privileged extension surface.
    assert ext_client.get(ACTIVITIES).status_code == 200


# ---------------- ingestion ----------------

def test_single_event_and_server_side_duration(ingest, ext_client):
    out = ingest(ev(minutes=12))
    assert out == {"data": {"received": 1, "accepted": 1, "duplicates": 0}}
    item = ext_client.get(ACTIVITIES).json()["data"][0]
    assert item["duration_seconds"] == 720
    assert item["source"] == "browser"
    assert item["started_at"] == "2026-12-16T09:00:00Z"
    assert item["ended_at"] == "2026-12-16T09:12:00Z"


def test_client_supplied_duration_is_rejected(ext_client, auth):
    r = ext_client.post(INGEST, json={"events": [ev(duration_seconds=1)]}, headers=auth)
    assert r.status_code == 422


def test_multi_event_batch(ingest, ext_client):
    out = ingest(ev("a.org"), ev("b.org"), ev("c.org"))
    assert out["data"] == {"received": 3, "accepted": 3, "duplicates": 0}
    assert ext_client.get(ACTIVITIES).json()["meta"]["total"] == 3


def test_empty_batch_is_422(ext_client, auth):
    r = ext_client.post(INGEST, json={"events": []}, headers=auth)
    assert r.status_code == 422


def test_batch_of_100_ok_and_101_rejected(ext_client, auth):
    ok = [ev(f"d{i}.org") for i in range(100)]
    assert ext_client.post(INGEST, json={"events": ok}, headers=auth).status_code == 200
    too_many = [ev(f"x{i}.org") for i in range(101)]
    r = ext_client.post(INGEST, json={"events": too_many}, headers=auth)
    assert r.status_code == 422
    assert ext_client.get(ACTIVITIES).json()["meta"]["total"] == 100


def test_oversized_body_is_413(ext_client, auth):
    r = ext_client.post(
        INGEST, content=b"x" * (65 * 1024),
        headers={**auth, "Content-Type": "application/json"},
    )
    assert r.status_code == 413
    assert r.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"


def test_invalid_uuid(ext_client, auth):
    r = ext_client.post(INGEST, json={"events": [ev(event_id="not-a-uuid")]}, headers=auth)
    assert r.status_code == 422
    assert "events.0.event_id" in first_error_fields(r)


@pytest.mark.parametrize(
    "domain",
    [
        "https://example.org", "example.org/path", "example.org?q=1", "example.org:8080",
        "user@example.org", "localhost", "192.168.1.10", "exa mple.org", "-bad.example.org",
        "", "a" * 64 + ".org", "example..org",
    ],
)
def test_invalid_domain(ext_client, auth, domain):
    r = ext_client.post(INGEST, json={"events": [ev(domain=domain)]}, headers=auth)
    assert r.status_code == 422, domain
    assert "events.0.domain" in first_error_fields(r)


def test_domain_is_normalized(ingest, ext_client):
    ingest(ev(domain="  WWW.Example.ORG. "), ev(domain="bücher.example", start=T0 + timedelta(hours=1)))
    domains = {a["domain"] for a in ext_client.get(ACTIVITIES).json()["data"]}
    assert domains == {"www.example.org", "xn--bcher-kva.example"}


@pytest.mark.parametrize("bad", ["yesterday", "2026-13-40T00:00:00Z", 1765875600, None, ""])
def test_invalid_timestamp(ext_client, auth, bad):
    r = ext_client.post(INGEST, json={"events": [ev(started_at=bad)]}, headers=auth)
    assert r.status_code == 422


def test_naive_timestamp_rejected(ext_client, auth):
    r = ext_client.post(
        INGEST, json={"events": [ev(started_at="2026-12-16T09:00:00")]}, headers=auth
    )
    assert r.status_code == 422
    assert "events.0.started_at" in first_error_fields(r)


def test_offset_timestamps_are_converted_to_utc(ingest, ext_client):
    ingest(ev(started_at="2026-12-16T16:00:00+07:00", ended_at="2026-12-16T16:30:00+07:00"))
    item = ext_client.get(ACTIVITIES).json()["data"][0]
    assert item["started_at"] == "2026-12-16T09:00:00Z"
    assert item["duration_seconds"] == 1800


@pytest.mark.parametrize("minutes", [0, -5])
def test_end_not_after_start_rejected(ext_client, auth, minutes):
    r = ext_client.post(INGEST, json={"events": [ev(minutes=minutes)]}, headers=auth)
    assert r.status_code == 422


def test_interval_over_24h_rejected(ext_client, auth):
    r = ext_client.post(INGEST, json={"events": [ev(minutes=24 * 60 + 1)]}, headers=auth)
    assert r.status_code == 422


def test_invalid_browser_rejected(ext_client, auth):
    r = ext_client.post(INGEST, json={"events": [ev(browser="Fire Fox!")]}, headers=auth)
    assert r.status_code == 422


def test_unknown_fields_rejected_so_no_url_or_title_can_be_sent(ext_client, auth):
    for extra in ({"url": "https://example.org/x?y=1"}, {"title": "Secret page"}):
        r = ext_client.post(INGEST, json={"events": [ev(**extra)]}, headers=auth)
        assert r.status_code == 422
    assert ext_client.get(ACTIVITIES).json()["meta"]["total"] == 0


def test_duplicate_event_is_idempotent(ingest, ext_client):
    event = ev()
    assert ingest(event)["data"]["accepted"] == 1
    again = ingest(event)
    assert again["data"] == {"received": 1, "accepted": 0, "duplicates": 1}
    assert ext_client.get(ACTIVITIES).json()["meta"]["total"] == 1


def test_duplicate_within_same_batch(ingest, ext_client):
    event = ev()
    out = ingest(event, dict(event))
    assert out["data"] == {"received": 2, "accepted": 1, "duplicates": 1}
    assert ext_client.get(ACTIVITIES).json()["meta"]["total"] == 1


def test_same_event_id_equivalent_representation_is_duplicate(ingest):
    event = ev()
    ingest(event)
    same_instant = {
        **event,
        "domain": event["domain"].upper(),
        "started_at": "2026-12-16T16:00:00+07:00",
        "ended_at": "2026-12-16T16:12:00+07:00",
    }
    assert ingest(same_instant)["data"]["duplicates"] == 1


def test_same_event_id_with_conflicting_payload_is_409_and_unchanged(ingest, ext_client, auth):
    event = ev()
    ingest(event)
    conflicting = {**event, "domain": "other.org"}
    r = ext_client.post(INGEST, json={"events": [conflicting]}, headers=auth)
    assert r.status_code == 409
    body = r.json()["error"]
    assert body["code"] == "CONFLICT"
    assert body["details"][0]["field"] == "events.0.event_id"
    stored = ext_client.get(ACTIVITIES).json()["data"]
    assert len(stored) == 1 and stored[0]["domain"] == "example.org"


def test_conflict_in_batch_is_atomic(ingest, ext_client, auth):
    existing = ev()
    ingest(existing)
    batch = [ev("new1.org"), {**existing, "minutes": 0, "ended_at": iso(T0 + timedelta(hours=2))}, ev("new2.org")]
    batch[1].pop("minutes")
    r = ext_client.post(INGEST, json={"events": batch}, headers=auth)
    assert r.status_code == 409
    assert ext_client.get(ACTIVITIES).json()["meta"]["total"] == 1


def test_validation_failure_in_batch_is_atomic(ext_client, auth):
    batch = [ev("good1.org"), ev("good2.org"), ev("bad domain")]
    r = ext_client.post(INGEST, json={"events": batch}, headers=auth)
    assert r.status_code == 422
    assert ext_client.get(ACTIVITIES).json()["meta"]["total"] == 0


def test_retry_after_user_correction_does_not_overwrite_it(ingest, ext_client):
    event = ev("khanacademy.org")
    ingest(event)
    activity = ext_client.get(ACTIVITIES).json()["data"][0]
    ext_client.patch(f"{ACTIVITIES}/{activity['id']}/classification", json={"category": "other"})
    assert ingest(event)["data"]["duplicates"] == 1  # not a conflict
    after = ext_client.get(ACTIVITIES).json()["data"][0]
    # the correction is a domain override now (source "override"); the retry must not undo it
    assert after["category"] == "other" and after["classification_source"] == "override"


# ---------------- automatic classification ----------------

def test_rule_classification_and_unknown_default(ingest, ext_client):
    ingest(ev("khanacademy.org"), ev("sub.khanacademy.org", start=T0 + timedelta(hours=1)),
           ev("unknown-site.example", start=T0 + timedelta(hours=2)))
    by_domain = {a["domain"]: a for a in ext_client.get(ACTIVITIES).json()["data"]}
    assert by_domain["khanacademy.org"]["category"] == "learning"
    assert by_domain["khanacademy.org"]["classification_source"] == "rule"
    assert by_domain["sub.khanacademy.org"]["category"] == "learning"
    unknown = by_domain["unknown-site.example"]
    assert (unknown["category"], unknown["classification_source"]) == ("unclassified", "unknown")


def test_rule_does_not_match_lookalike_suffix(ingest, ext_client):
    ingest(ev("notkhanacademy.org"))
    item = ext_client.get(ACTIVITIES).json()["data"][0]
    assert item["category"] == "unclassified"


def test_more_specific_rule_wins():
    from app.services.classification import classify_domain

    # scholar.google.com is research; plain google.com has no rule.
    assert classify_domain("scholar.google.com")[0] == "research"
    assert classify_domain("www.google.com")[0] == "unclassified"


# ---------------- history ----------------

def test_empty_history(ext_client):
    r = ext_client.get(ACTIVITIES)
    assert r.status_code == 200
    assert r.json() == {"data": [], "meta": {"limit": 50, "offset": 0, "total": 0}}


def test_history_response_has_no_url_or_title_fields(ingest, ext_client):
    ingest(ev())
    item = ext_client.get(ACTIVITIES).json()["data"][0]
    assert set(item) == {
        "id", "event_id", "source", "browser", "domain", "started_at", "ended_at",
        "duration_seconds", "category", "classification_source", "created_at",
    }


def test_pagination_and_deterministic_order(ingest, ext_client):
    same_start = [ev(f"tie{i}.org", start=T0) for i in range(3)]
    later = [ev(f"late{i}.org", start=T0 + timedelta(hours=i + 1)) for i in range(4)]
    ingest(*same_start, *later)

    full = ext_client.get(ACTIVITIES, params={"limit": 100}).json()["data"]
    assert [a["started_at"] for a in full] == sorted((a["started_at"] for a in full), reverse=True)
    ties = [a["id"] for a in full if a["started_at"] == iso(T0)]
    assert ties == sorted(ties)  # tie-breaker: id ascending

    page1 = ext_client.get(ACTIVITIES, params={"limit": 3, "offset": 0}).json()
    page2 = ext_client.get(ACTIVITIES, params={"limit": 3, "offset": 3}).json()
    page3 = ext_client.get(ACTIVITIES, params={"limit": 3, "offset": 6}).json()
    assert page1["meta"] == {"limit": 3, "offset": 0, "total": 7}
    combined = page1["data"] + page2["data"] + page3["data"]
    assert [a["id"] for a in combined] == [a["id"] for a in full]
    assert len(page3["data"]) == 1


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 101}, {"offset": -1}, {"limit": "x"}])
def test_pagination_bounds(ext_client, params):
    assert ext_client.get(ACTIVITIES, params=params).status_code == 422


def test_date_filters(ingest, ext_client):
    for i in range(5):
        ingest(ev(f"day{i}.org", start=T0 + timedelta(days=i)))
    r = ext_client.get(
        ACTIVITIES,
        params={"start_at": iso(T0 + timedelta(days=1)), "end_at": iso(T0 + timedelta(days=3))},
    )
    assert sorted(a["domain"] for a in r.json()["data"]) == ["day1.org", "day2.org"]  # end exclusive
    only_start = ext_client.get(ACTIVITIES, params={"start_at": iso(T0 + timedelta(days=4))})
    assert [a["domain"] for a in only_start.json()["data"]] == ["day4.org"]


def test_category_and_domain_filters(ingest, ext_client):
    ingest(ev("khanacademy.org"), ev("netflix.com", start=T0 + timedelta(hours=1)),
           ev("khanacademy.org", start=T0 + timedelta(hours=2)))
    by_cat = ext_client.get(ACTIVITIES, params={"category": "learning"}).json()
    assert by_cat["meta"]["total"] == 2
    by_domain = ext_client.get(ACTIVITIES, params={"domain": "NETFLIX.com"}).json()
    assert [a["domain"] for a in by_domain["data"]] == ["netflix.com"]
    assert ext_client.get(ACTIVITIES, params={"category": "gaming"}).status_code == 422
    assert ext_client.get(ACTIVITIES, params={"domain": "https://x.org/a"}).status_code == 422


def test_invalid_date_range(ext_client):
    r = ext_client.get(
        ACTIVITIES, params={"start_at": iso(T0 + timedelta(days=1)), "end_at": iso(T0)}
    )
    assert r.status_code == 422
    assert "end_at" in first_error_fields(r)
    equal = ext_client.get(ACTIVITIES, params={"start_at": iso(T0), "end_at": iso(T0)})
    assert equal.status_code == 422


def test_naive_or_malformed_query_dates_rejected(ext_client):
    assert ext_client.get(ACTIVITIES, params={"start_at": "2026-12-16T00:00:00"}).status_code == 422
    assert ext_client.get(ACTIVITIES, params={"start_at": "garbage"}).status_code == 422


# ---------------- summary ----------------

@pytest.fixture
def seeded(ingest):
    ingest(
        ev("khanacademy.org", start=T0, minutes=30),                       # learning 1800
        ev("coursera.org", start=T0 + timedelta(hours=1), minutes=10),    # learning 600
        ev("netflix.com", start=T0 + timedelta(hours=2), minutes=20),     # entertainment 1200
        ev("khanacademy.org", start=T0 + timedelta(hours=3), minutes=5),  # learning 300
        ev("mystery.example", start=T0 + timedelta(hours=4), minutes=1),  # unclassified 60
        ev("khanacademy.org", start=T0 + timedelta(days=2), minutes=50),  # outside the window
    )


def window(**extra):
    return {"start_at": iso(T0), "end_at": iso(T0 + timedelta(days=1)), **extra}


def test_summary_totals_and_period(seeded, ext_client):
    r = ext_client.get(SUMMARY, params=window())
    assert r.status_code == 200
    data = r.json()["data"]
    assert data["total_observed_duration_seconds"] == 1800 + 600 + 1200 + 300 + 60
    assert data["event_count"] == 5
    assert data["period"] == {"start_at": "2026-12-16T09:00:00Z", "end_at": "2026-12-17T09:00:00Z"}
    assert "effective" not in r.text.lower() and "study_time" not in r.text.lower()


def test_summary_by_category(seeded, ext_client):
    data = ext_client.get(SUMMARY, params=window()).json()["data"]
    cats = {c["category"]: c for c in data["by_category"]}
    assert set(cats) == {"learning", "research", "entertainment", "communication", "other", "unclassified"}
    assert (cats["learning"]["duration_seconds"], cats["learning"]["event_count"]) == (2700, 3)
    assert (cats["entertainment"]["duration_seconds"], cats["entertainment"]["event_count"]) == (1200, 1)
    assert (cats["unclassified"]["duration_seconds"], cats["unclassified"]["event_count"]) == (60, 1)
    assert (cats["research"]["duration_seconds"], cats["research"]["event_count"]) == (0, 0)
    assert sum(c["duration_seconds"] for c in cats.values()) == data["total_observed_duration_seconds"]


def test_summary_by_domain_sorted_and_limited(seeded, ext_client):
    data = ext_client.get(SUMMARY, params=window()).json()["data"]
    assert [(d["domain"], d["duration_seconds"], d["event_count"]) for d in data["by_domain"]] == [
        ("khanacademy.org", 2100, 2),
        ("netflix.com", 1200, 1),
        ("coursera.org", 600, 1),
        ("mystery.example", 60, 1),
    ]
    assert data["domain_count"] == 4
    limited = ext_client.get(SUMMARY, params=window(domain_limit=2)).json()["data"]
    assert [d["domain"] for d in limited["by_domain"]] == ["khanacademy.org", "netflix.com"]
    assert limited["domain_count"] == 4


def test_summary_empty_period(ext_client):
    data = ext_client.get(SUMMARY, params=window()).json()["data"]
    assert data["total_observed_duration_seconds"] == 0 and data["event_count"] == 0
    assert data["by_domain"] == [] and len(data["by_category"]) == 6


def test_summary_utc_consistency(ingest, ext_client):
    # 06:30 on the 17th at +07:00 is 23:30 on the 16th UTC, so it belongs to the 16th.
    ingest(ev(started_at="2026-12-17T06:30:00+07:00", ended_at="2026-12-17T06:45:00+07:00"))
    day16 = ext_client.get(SUMMARY, params={"start_at": "2026-12-16T00:00:00Z", "end_at": "2026-12-17T00:00:00Z"})
    day17 = ext_client.get(SUMMARY, params={"start_at": "2026-12-17T00:00:00Z", "end_at": "2026-12-18T00:00:00Z"})
    assert day16.json()["data"]["event_count"] == 1
    assert day17.json()["data"]["event_count"] == 0
    # Same window expressed with an offset gives the same answer.
    shifted = ext_client.get(SUMMARY, params={"start_at": "2026-12-16T07:00:00+07:00", "end_at": "2026-12-17T07:00:00+07:00"})
    assert shifted.json()["data"]["period"]["start_at"] == "2026-12-16T00:00:00Z"
    assert shifted.json()["data"]["event_count"] == 1


def test_summary_requires_valid_range(ext_client):
    assert ext_client.get(SUMMARY).status_code == 422
    assert ext_client.get(SUMMARY, params={"start_at": iso(T0)}).status_code == 422
    bad = ext_client.get(SUMMARY, params={"start_at": iso(T0 + timedelta(days=1)), "end_at": iso(T0)})
    assert bad.status_code == 422
    naive = ext_client.get(SUMMARY, params={"start_at": "2026-12-16T00:00:00", "end_at": "2026-12-17T00:00:00Z"})
    assert naive.status_code == 422


def test_summary_reflects_manual_correction(seeded, ext_client):
    netflix = ext_client.get(ACTIVITIES, params={"domain": "netflix.com"}).json()["data"][0]
    ext_client.patch(f"{ACTIVITIES}/{netflix['id']}/classification", json={"category": "learning"})
    cats = {c["category"]: c for c in ext_client.get(SUMMARY, params=window()).json()["data"]["by_category"]}
    assert cats["learning"]["duration_seconds"] == 3900
    assert cats["entertainment"]["duration_seconds"] == 0


# ---------------- manual classification ----------------

def _first(ext_client):
    return ext_client.get(ACTIVITIES).json()["data"][0]


def test_manual_correction(ingest, ext_client):
    ingest(ev("mystery.example"))
    activity = _first(ext_client)
    assert activity["classification_source"] == "unknown"
    r = ext_client.patch(f"{ACTIVITIES}/{activity['id']}/classification", json={"category": "learning"})
    assert r.status_code == 200
    data = r.json()["data"]
    assert data["category"] == "learning"
    assert data["classification_source"] == "override"  # a manual decision for the whole domain
    assert data["id"] == activity["id"]
    persisted = _first(ext_client)
    assert (persisted["category"], persisted["classification_source"]) == ("learning", "override")


def test_correction_overrides_rule_and_applies_to_the_whole_domain(ingest, ext_client):
    """Behaviour change (domain-level overrides): one correction classifies the DOMAIN."""
    ingest(ev("netflix.com"), ev("netflix.com", start=T0 + timedelta(hours=1)), ev("khanacademy.org"))
    items = ext_client.get(ACTIVITIES).json()["data"]
    first = min((a for a in items if a["domain"] == "netflix.com"), key=lambda a: a["started_at"])
    ext_client.patch(f"{ACTIVITIES}/{first['id']}/classification", json={"category": "research"})
    items = ext_client.get(ACTIVITIES).json()["data"]
    netflix = [a for a in items if a["domain"] == "netflix.com"]
    assert [(a["category"], a["classification_source"]) for a in netflix] == [("research", "override")] * 2
    other = next(a for a in items if a["domain"] == "khanacademy.org")
    assert (other["category"], other["classification_source"]) == ("learning", "rule")  # other domains untouched
    # Future events from the same domain inherit the override.
    ingest(ev("netflix.com", start=T0 + timedelta(hours=5)))
    newest = ext_client.get(ACTIVITIES, params={"limit": 1}).json()["data"][0]
    assert newest["category"] == "research" and newest["classification_source"] == "override"


def test_correction_can_target_every_category(ingest, ext_client):
    ingest(ev())
    activity_id = _first(ext_client)["id"]
    for category in ("learning", "research", "entertainment", "communication", "other", "unclassified"):
        r = ext_client.patch(f"{ACTIVITIES}/{activity_id}/classification", json={"category": category})
        assert r.status_code == 200 and r.json()["data"]["classification_source"] == "override"


@pytest.mark.parametrize("body", [{"category": "gaming"}, {"category": None}, {}, {"category": "other", "domain": "x.org"}, {"category": "other", "classification_source": "rule"}])
def test_invalid_correction_body(ingest, ext_client, body):
    ingest(ev())
    activity = _first(ext_client)
    r = ext_client.patch(f"{ACTIVITIES}/{activity['id']}/classification", json=body)
    assert r.status_code == 422
    assert _first(ext_client)["classification_source"] == "unknown"


def test_correction_unknown_activity_is_404(ext_client):
    r = ext_client.patch(f"{ACTIVITIES}/{uuid4()}/classification", json={"category": "other"})
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "NOT_FOUND"


def test_correction_malformed_id_is_422(ext_client):
    r = ext_client.patch(f"{ACTIVITIES}/not-a-uuid/classification", json={"category": "other"})
    assert r.status_code == 422


# ---------------- OpenAPI / privacy ----------------

def test_openapi_exposes_new_routes_without_privacy_sensitive_fields(ext_client):
    spec = ext_client.get("/openapi.json").json()
    paths = spec["paths"]
    assert "post" in paths["/api/v1/extension/activity-events"]
    assert "get" in paths["/api/v1/activities"]
    assert "get" in paths["/api/v1/activities/summary"]
    assert "patch" in paths["/api/v1/activities/{activity_id}/classification"]
    props = set()
    for name in ("ActivityEventIn", "ActivityRead"):
        props |= set(spec["components"]["schemas"][name]["properties"])
    assert not props & {"url", "title", "query", "content", "page_title", "duration_seconds_client"}
    assert "duration_seconds" not in spec["components"]["schemas"]["ActivityEventIn"]["properties"]
