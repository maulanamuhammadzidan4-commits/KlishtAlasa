"""Persistent domain-level manual classification overrides.

Precedence: domain override > deterministic rule > unclassified.
Policy for stored activities (docs/API.md, docs/DATABASE.md):
  * set/update override  -> rows of that domain whose source is not the legacy "user" become the
                            override category with source "override"
  * delete override      -> rows with source "override" fall back to rule/"unclassified"
  * legacy "user" rows (per-event corrections made before overrides existed) are never touched,
    and other domains are never touched.
"""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import event as sa_event
from sqlalchemy import func, select, text
from sqlalchemy.orm import sessionmaker

from app.db.session import Base, create_db_engine, get_db
from app.main import app
from app.models.activity import ActivityEvent
from app.models.domain_override import DomainClassificationOverride
from app.schemas.activity import ActivityEventIn
from app.services import activities as activity_service
from app.services import domain_overrides as override_service

INGEST = "/api/v1/extension/activity-events"
ACTIVITIES = "/api/v1/activities"
SUMMARY = "/api/v1/activities/summary"
OVERRIDES = "/api/v1/domain-classification-overrides"
T0 = datetime(2026, 12, 16, 9, 0, 0, tzinfo=timezone.utc)


def iso(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def ev(domain="example.org", start=T0, minutes=12):
    return {
        "event_id": str(uuid4()), "browser": "firefox", "domain": domain,
        "started_at": iso(start), "ended_at": iso(start + timedelta(minutes=minutes)),
    }


@pytest.fixture
def ingest(ext_client, auth):
    def _ingest(*events):
        r = ext_client.post(INGEST, json={"events": list(events)}, headers=auth)
        assert r.status_code == 200, r.text
        return r.json()["data"]
    return _ingest


@pytest.fixture
def put(ext_client):
    def _put(domain, category, expected=(200, 201)):
        r = ext_client.put(f"{OVERRIDES}/{domain}", json={"category": category})
        assert r.status_code in expected, r.text
        return r.json()["data"]
    return _put


def rows(ext_client, domain=None):
    params = {"limit": 100}
    if domain:
        params["domain"] = domain
    data = ext_client.get(ACTIVITIES, params=params).json()["data"]
    return sorted(data, key=lambda a: a["started_at"])


def pair(a):
    return (a["category"], a["classification_source"])


# ---------------- precedence and inheritance ----------------

def test_override_takes_precedence_over_deterministic_rule(ext_client, ingest, put):
    put("netflix.com", "research")  # the rule says entertainment
    ingest(ev("netflix.com"))
    assert pair(rows(ext_client)[0]) == ("research", "override")


def test_new_events_inherit_an_existing_override(ext_client, ingest, put):
    put("mystery.example", "learning")
    ingest(ev("mystery.example"), ev("mystery.example", start=T0 + timedelta(days=1)))
    assert [pair(a) for a in rows(ext_client)] == [("learning", "override")] * 2


def test_without_override_the_deterministic_rule_applies(ext_client, ingest, put):
    put("netflix.com", "research")
    ingest(ev("khanacademy.org"), ev("sub.khanacademy.org"))  # other domains: rules unaffected
    assert [pair(a) for a in rows(ext_client)] == [("learning", "rule")] * 2


def test_unknown_domain_without_override_stays_unclassified(ext_client, ingest, put):
    put("other.example", "learning")
    ingest(ev("mystery.example"))
    assert pair(rows(ext_client)[0]) == ("unclassified", "unknown")


def test_updating_an_override_changes_future_and_stored_events(ext_client, ingest, put):
    put("mystery.example", "learning")
    ingest(ev("mystery.example"))
    put("mystery.example", "other")
    ingest(ev("mystery.example", start=T0 + timedelta(days=1)))
    assert [pair(a) for a in rows(ext_client)] == [("other", "override")] * 2


def test_override_to_unclassified_beats_a_rule(ext_client, ingest, put):
    put("netflix.com", "unclassified")
    ingest(ev("netflix.com"))
    assert pair(rows(ext_client)[0]) == ("unclassified", "override")  # manual, not "unknown"


# ---------------- existing records: documented policy ----------------

def test_put_reclassifies_stored_rows_of_that_domain_only(ext_client, ingest, put):
    ingest(ev("netflix.com"), ev("netflix.com", start=T0 + timedelta(hours=1)), ev("khanacademy.org"))
    result = put("netflix.com", "research", expected=(201,))
    assert result["affected_activities"] == 2
    items = rows(ext_client)
    assert [pair(a) for a in items if a["domain"] == "netflix.com"] == [("research", "override")] * 2
    assert pair(next(a for a in items if a["domain"] == "khanacademy.org")) == ("learning", "rule")


def test_delete_restores_rule_or_unclassified_for_stored_and_future_events(ext_client, ingest, put):
    put("netflix.com", "research")
    put("mystery.example", "learning")
    ingest(ev("netflix.com"), ev("mystery.example"))
    r = ext_client.delete(f"{OVERRIDES}/netflix.com")
    assert r.status_code == 200 and r.json()["data"] == {"domain": "netflix.com", "affected_activities": 1}
    assert ext_client.delete(f"{OVERRIDES}/mystery.example").status_code == 200
    assert sorted(pair(a) for a in rows(ext_client)) == sorted([("entertainment", "rule"), ("unclassified", "unknown")])
    ingest(ev("netflix.com", start=T0 + timedelta(days=1)), ev("mystery.example", start=T0 + timedelta(days=1)))
    assert sorted(pair(a) for a in rows(ext_client)) == sorted(
        [("entertainment", "rule")] * 2 + [("unclassified", "unknown")] * 2
    )
    assert ext_client.get(OVERRIDES).json()["data"] == []


def test_delete_unknown_override_is_404(ext_client):
    r = ext_client.delete(f"{OVERRIDES}/never-set.example")
    assert r.status_code == 404 and r.json()["error"]["code"] == "NOT_FOUND"


def _make_legacy_user_row(activity_id, category):
    """Simulate a per-event correction made before overrides existed (source 'user')."""
    gen = app.dependency_overrides[get_db]()
    session = next(gen)
    try:
        session.execute(
            text("UPDATE activity_events SET category=:c, classification_source='user' WHERE id=:i"),
            {"c": category, "i": activity_id},
        )
        session.commit()
    finally:
        gen.close()


def test_legacy_user_decisions_survive_override_changes_and_deletion(ext_client, ingest, put):
    ingest(ev("netflix.com"), ev("netflix.com", start=T0 + timedelta(hours=1)))
    first, second = rows(ext_client)
    _make_legacy_user_row(first["id"], "other")

    result = put("netflix.com", "research")
    assert result["affected_activities"] == 1  # only the non-legacy row
    first, second = rows(ext_client)
    assert pair(first) == ("other", "user") and pair(second) == ("research", "override")

    ext_client.delete(f"{OVERRIDES}/netflix.com")
    first, second = rows(ext_client)
    assert pair(first) == ("other", "user")  # still the user's own decision
    assert pair(second) == ("entertainment", "rule")


def test_explicit_patch_on_a_legacy_row_replaces_that_rows_old_decision(ext_client, ingest):
    ingest(ev("netflix.com"), ev("netflix.com", start=T0 + timedelta(hours=1)))
    first, second = rows(ext_client)
    _make_legacy_user_row(first["id"], "other")
    r = ext_client.patch(f"{ACTIVITIES}/{first['id']}/classification", json={"category": "learning"})
    assert r.status_code == 200 and pair(r.json()["data"]) == ("learning", "override")
    assert [pair(a) for a in rows(ext_client)] == [("learning", "override")] * 2


# ---------------- PATCH /activities/{id}/classification ----------------

def test_patch_establishes_the_domain_override(ext_client, ingest):
    ingest(ev("mystery.example"), ev("mystery.example", start=T0 + timedelta(hours=1)), ev("khanacademy.org"))
    target = rows(ext_client, "mystery.example")[0]
    r = ext_client.patch(f"{ACTIVITIES}/{target['id']}/classification", json={"category": "communication"})
    assert r.status_code == 200
    assert set(r.json()["data"]) == set(target)  # response shape unchanged (ActivityRead)
    listed = ext_client.get(OVERRIDES).json()["data"]
    assert [(o["domain"], o["category"]) for o in listed] == [("mystery.example", "communication")]
    assert [pair(a) for a in rows(ext_client, "mystery.example")] == [("communication", "override")] * 2
    assert pair(rows(ext_client, "khanacademy.org")[0]) == ("learning", "rule")
    ingest(ev("mystery.example", start=T0 + timedelta(days=2)))
    assert pair(rows(ext_client, "mystery.example")[-1]) == ("communication", "override")


def test_patch_then_put_then_delete_stay_consistent(ext_client, ingest, put):
    ingest(ev("netflix.com"))
    activity = rows(ext_client)[0]
    ext_client.patch(f"{ACTIVITIES}/{activity['id']}/classification", json={"category": "other"})
    put("netflix.com", "learning")
    assert pair(rows(ext_client)[0]) == ("learning", "override")
    ext_client.delete(f"{OVERRIDES}/netflix.com")
    assert pair(rows(ext_client)[0]) == ("entertainment", "rule")


def test_summary_and_category_filter_follow_overrides(ext_client, ingest, put):
    ingest(ev("netflix.com", minutes=60), ev("khanacademy.org", minutes=30))
    params = {"start_at": iso(T0 - timedelta(hours=1)), "end_at": iso(T0 + timedelta(hours=3))}
    put("netflix.com", "learning")
    by_cat = {c["category"]: c["duration_seconds"] for c in ext_client.get(SUMMARY, params=params).json()["data"]["by_category"]}
    assert by_cat["learning"] == 5400 and by_cat["entertainment"] == 0
    listed = ext_client.get(ACTIVITIES, params={"category": "learning", "limit": 100}).json()
    assert listed["meta"]["total"] == 2


# ---------------- API: create / list / delete / validation ----------------

def test_put_creates_201_then_updates_200_and_list_reflects_it(ext_client, put):
    created = put("example.org", "learning", expected=(201,))
    assert set(created) == {"domain", "category", "created_at", "updated_at", "affected_activities"}
    assert created["affected_activities"] == 0
    updated = put("example.org", "other", expected=(200,))
    assert updated["created_at"] == created["created_at"] and updated["updated_at"] >= created["updated_at"]
    body = ext_client.get(OVERRIDES).json()
    assert [(o["domain"], o["category"]) for o in body["data"]] == [("example.org", "other")]
    assert body["meta"] == {"limit": 50, "offset": 0, "total": 1}


def test_list_is_ordered_and_paginated(ext_client, put):
    for d in ("c.example", "a.example", "b.example"):
        put(d, "other")
    body = ext_client.get(OVERRIDES, params={"limit": 2}).json()
    assert [o["domain"] for o in body["data"]] == ["a.example", "b.example"] and body["meta"]["total"] == 3
    assert [o["domain"] for o in ext_client.get(OVERRIDES, params={"limit": 2, "offset": 2}).json()["data"]] == ["c.example"]
    for bad in ({"limit": 0}, {"limit": 101}, {"offset": -1}):
        assert ext_client.get(OVERRIDES, params=bad).status_code == 422


def test_domain_normalization_prevents_duplicates(ext_client, ingest, put):
    first = put("Example.COM.", "learning", expected=(201,))
    assert first["domain"] == "example.com"
    put("EXAMPLE.com", "other", expected=(200,))  # same row, not a second one
    put("münchen.example", "other", expected=(201,))
    domains = [o["domain"] for o in ext_client.get(OVERRIDES).json()["data"]]
    assert domains == ["example.com", "xn--mnchen-3ya.example"]
    ingest(ev("EXAMPLE.com"))  # ingestion normalizes the same way
    assert pair(rows(ext_client)[0]) == ("other", "override")
    assert ext_client.delete(f"{OVERRIDES}/EXAMPLE.COM.").status_code == 200  # casing/dot irrelevant


@pytest.mark.parametrize("domain", ["localhost", "127.0.0.1", "exa mple.org", "a_b.example", "-bad.example", "a" * 64 + ".org", "x" * 260 + ".org"])
def test_invalid_domains_are_rejected_without_writing(ext_client, domain):
    for method in (lambda: ext_client.put(f"{OVERRIDES}/{domain}", json={"category": "other"}), lambda: ext_client.delete(f"{OVERRIDES}/{domain}")):
        r = method()
        assert r.status_code == 422, (domain, r.text)
        assert r.json()["error"]["code"] == "VALIDATION_ERROR"
        assert [d["field"] for d in r.json()["error"]["details"]] == ["domain"]
    assert ext_client.get(OVERRIDES).json()["meta"]["total"] == 0


def test_slashes_in_the_domain_never_reach_the_override_service(ext_client):
    # Starlette decodes %2F to "/" before routing, so these do not match the route at all (404): nothing is written.
    for path in ("http:%2F%2Fexample.org", "example.org%2Fpath", "example.org/path"):
        assert ext_client.put(f"{OVERRIDES}/{path}", json={"category": "other"}).status_code in (404, 405)
    assert ext_client.get(OVERRIDES).json()["meta"]["total"] == 0


@pytest.mark.parametrize("body", [{"category": "gaming"}, {"category": None}, {}, {"category": "other", "domain": "x.example"}, {"category": "other", "source": "rule"}])
def test_invalid_category_or_body_is_rejected(ext_client, body):
    r = ext_client.put(f"{OVERRIDES}/example.org", json=body)
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"
    assert ext_client.get(OVERRIDES).json()["meta"]["total"] == 0


def test_every_category_is_a_valid_override(ext_client, put):
    for category in ("learning", "research", "entertainment", "communication", "other", "unclassified"):
        assert put("example.org", category)["category"] == category


# ---------------- persistence across restarts ----------------

def _session_factory(db_file):
    engine = create_db_engine(f"sqlite:///{db_file}")
    return engine, sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def _event(domain, start=T0):
    return ActivityEventIn(
        event_id=uuid4(), browser="firefox", domain=domain,
        started_at=start.isoformat(), ended_at=(start + timedelta(minutes=10)).isoformat(),
    )


def test_override_survives_a_backend_restart(tmp_path):
    db_file = tmp_path / "restart.db"
    engine, factory = _session_factory(db_file)
    Base.metadata.create_all(engine)
    with factory() as s:
        override_service.set_override(s, "Netflix.com", "research")
    engine.dispose()  # "backend stops": every connection and cache is gone

    engine2, factory2 = _session_factory(db_file)  # "backend starts again" on the same file
    with factory2() as s:
        assert [(o.domain, o.category) for o in override_service.list_overrides(s, limit=10, offset=0)[0]] == [("netflix.com", "research")]
        activity_service.ingest_events(s, [_event("netflix.com", T0 + timedelta(days=30))])
        row = s.scalars(select(ActivityEvent)).one()
        assert (row.category, row.classification_source) == ("research", "override")
    engine2.dispose()


# ---------------- efficiency and concurrency ----------------

def _count_selects(engine):
    statements = []

    @sa_event.listens_for(engine, "before_cursor_execute")
    def _capture(conn, cursor, statement, params, context, executemany):
        if statement.lstrip().upper().startswith("SELECT"):
            statements.append(statement)

    return statements


@pytest.mark.parametrize("size", [1, 10, 100])
def test_batch_ingestion_has_a_constant_number_of_selects(tmp_path, size):
    """No N+1: the number of SELECTs must not grow with the number of events/domains in the batch."""
    engine, factory = _session_factory(tmp_path / f"n1-{size}.db")
    Base.metadata.create_all(engine)
    with factory() as s:
        for i in range(0, size, 2):  # half of the domains have an override
            override_service.set_override(s, f"site{i}.example.org", "learning")
    statements = _count_selects(engine)
    with factory() as s:
        events = [_event(f"site{i}.example.org", T0 + timedelta(minutes=20 * i)) for i in range(size)]
        result = activity_service.ingest_events(s, events)
    assert result.accepted == size
    assert len(statements) <= 3, statements  # existing-ids lookup + override lookup + re-check under lock
    with factory() as s:
        cats = {r.domain: r.category for r in s.scalars(select(ActivityEvent))}
    assert all(cats[f"site{i}.example.org"] == ("learning" if i % 2 == 0 else "unclassified") for i in range(size))
    engine.dispose()


def test_override_written_during_ingestion_is_not_missed(tmp_path, monkeypatch):
    """An override committed between the first lookup and the INSERT must still apply (re-checked under the write lock)."""
    engine, factory = _session_factory(tmp_path / "race.db")
    Base.metadata.create_all(engine)
    with factory() as s:
        override_service.set_override(s, "mystery.example", "learning")

    real = override_service.load_overrides
    calls = {"n": 0}

    def stale_first_lookup(db, domains):
        calls["n"] += 1
        return {} if calls["n"] == 1 else real(db, domains)  # first answer was read "before" the override existed

    monkeypatch.setattr(override_service, "load_overrides", stale_first_lookup)
    with factory() as s:
        activity_service.ingest_events(s, [_event("mystery.example")])
    assert calls["n"] == 2
    with factory() as s:
        row = s.scalars(select(ActivityEvent)).one()
        assert (row.category, row.classification_source) == ("learning", "override")
    engine.dispose()


def test_override_table_holds_one_row_per_normalized_domain(ext_client, put):
    for variant in ("Example.org", "example.ORG.", "EXAMPLE.org"):
        put(variant, "other")
    gen = app.dependency_overrides[get_db]()
    session = next(gen)
    try:
        assert session.scalar(select(func.count()).select_from(DomainClassificationOverride)) == 1
    finally:
        gen.close()
