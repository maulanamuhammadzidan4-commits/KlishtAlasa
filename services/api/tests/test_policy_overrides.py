"""M5 override lifecycle: creation, expiry, early end, multiple policies."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.core.errors import ConflictError
from app.models.policy import AuditEvent, PolicyOverride
from app.schemas.policy import ExtensionPolicySet, OverrideCreate
from app.services import policies as service
from tests.test_policies import EXT, URL, act, create, ok, patch, session

T0 = datetime(2026, 12, 23, 9, 0, tzinfo=timezone.utc)


@pytest.fixture
def clock(monkeypatch):
    now = [T0]
    monkeypatch.setattr(service, "utcnow", lambda: now[0])
    return now


def active(client, *domains):
    rule = {"domains": list(domains or ["youtube.com"])}
    return ok(act(client, create(client, rule_config=rule), "approve"))


def override(client, policy, **changes):
    payload = {
        "revision": policy["revision"],
        "domain": "youtube.com",
        "reason": "Lecture video",
        "duration_minutes": 15,
        **changes,
    }
    return client.post(f"{URL}/{policy['id']}/overrides", json=payload)


def created(response):
    assert response.status_code == 201, response.text
    return response.json()["data"]


def end(client, policy, override_id, revision=None):
    return client.post(
        f"{URL}/{policy['id']}/overrides/{override_id}/end",
        json={"revision": revision or policy["revision"]},
    )


def read(client, policy):
    return ok(client.get(f"{URL}/{policy['id']}"))


def override_events():
    rows = session().scalars(select(AuditEvent)).all()
    return sorted(
        (r.event_metadata["revision"], r.action, r.event_metadata.get("cause"))
        for r in rows
        if "override_id" in r.event_metadata
    )


def extension(client, auth):
    return ok(client.get(EXT, headers=auth))


def blocked(data, host, at):
    return service.is_host_blocked(host, ExtensionPolicySet.model_validate(data), at)


@pytest.mark.parametrize("minutes", [5, 15, 30])
def test_create_keeps_status_and_is_audited(client, clock, minutes):
    policy = active(client)
    result = created(override(client, policy, duration_minutes=minutes, reason="  why  "))
    assert (result["status"], result["revision"]) == ("active", policy["revision"] + 1)
    assert result["rule_config"] == policy["rule_config"]
    assert result["approved_at"] == policy["approved_at"]
    [item] = result["active_overrides"]
    assert (item["domain"], item["reason"], item["duration_minutes"]) == ("youtube.com", "why", minutes)
    assert datetime.fromisoformat(item["expires_at"]) == T0 + timedelta(minutes=minutes)
    assert read(client, policy) == result
    assert client.get(URL).json()["data"][0] == result
    assert override_events() == [(3, "policy.override_created", None)]


@pytest.mark.parametrize(
    "changes",
    [
        {"duration_minutes": 0},
        {"duration_minutes": 10},
        {"duration_minutes": 31},
        {"duration_minutes": "15"},
        {"duration_minutes": 15.0},
        {"reason": "   "},
        {"reason": "x" * 501},
        {"reason": None},
        {"domain": "*.youtube.com"},
        {"domain": "vimeo.com"},
        {"domain": "notyoutube.com"},
        {"expires_at": "2027-01-01T00:00:00Z"},
    ],
)
def test_invalid_override_changes_nothing(client, changes):
    policy = active(client)
    response = override(client, policy, **changes)
    assert response.status_code == 422, response.text
    assert read(client, policy) == policy
    assert override_events() == []


def test_parent_of_a_blocked_domain_is_not_covered(client):
    policy = active(client, "m.youtube.com")
    assert override(client, policy, domain="youtube.com").status_code == 422
    created(override(client, policy, domain="m.youtube.com", reason="x" * 500))


@pytest.mark.parametrize("steps", [[], ["approve", "pause"]])
def test_only_active_policies_can_be_overridden(client, steps):
    policy = create(client)
    for step in steps:
        policy = ok(act(client, policy, step))
    response = override(client, policy)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_OPERATION"


def test_conflicts(client, clock):
    policy = active(client)
    current = created(override(client, policy))
    assert override(client, policy, domain="m.youtube.com").status_code == 409  # stale
    duplicate = override(client, current, domain="YOUTUBE.com.")
    assert duplicate.status_code == 409
    assert read(client, policy) == current
    both = created(override(client, current, domain="m.youtube.com", duration_minutes=5))
    assert [o["domain"] for o in both["active_overrides"]] == ["m.youtube.com", "youtube.com"]


def test_expiry_boundary_is_automatic_and_silent(ext_client, auth, clock):
    policy = created(override(ext_client, active(ext_client)))
    item = policy["active_overrides"][0]
    clock[0] = T0 + timedelta(minutes=15, microseconds=-1)
    before = extension(ext_client, auth)
    assert [e["id"] for e in before["policies"][0]["exceptions"]] == [item["id"]]
    assert "reason" not in before["policies"][0]["exceptions"][0]
    assert not blocked(before, "youtube.com", clock[0])
    # A cached (stale) copy stops honoring the exception at expires_at.
    assert blocked(before, "youtube.com", T0 + timedelta(minutes=15))

    clock[0] = T0 + timedelta(minutes=15)
    after = extension(ext_client, auth)
    assert after["policies"][0]["exceptions"] == []
    assert after["snapshot"] != before["snapshot"]
    now = read(ext_client, policy)
    assert now == {**policy, "active_overrides": []}
    assert end(ext_client, now, item["id"]).status_code == 400
    assert len(override_events()) == 1
    created(override(ext_client, now))  # a new one is allowed after expiry


def test_early_end(client, clock):
    policy = created(override(client, active(client)))
    override_id = policy["active_overrides"][0]["id"]
    assert end(client, policy, override_id, revision=1).status_code == 409
    clock[0] = T0 + timedelta(minutes=1)
    result = ok(end(client, policy, override_id))
    assert (result["status"], result["revision"], result["active_overrides"]) == ("active", 4, [])
    again = end(client, result, override_id)
    assert again.status_code == 400
    assert override_events() == [
        (3, "policy.override_created", None),
        (4, "policy.override_ended", "user"),
    ]
    assert session().get(PolicyOverride, override_id).ended_at == clock[0]


def test_unknown_or_foreign_override_is_404(client):
    first = created(override(client, active(client)))
    other = active(client, "x.com")
    foreign = first["active_overrides"][0]["id"]
    assert end(client, other, foreign).status_code == 404
    assert end(client, other, str(uuid4())).status_code == 404
    assert override(client, {"id": str(uuid4()), "revision": 1}).status_code == 404
    assert len(read(client, first)["active_overrides"]) == 1


def test_override_does_not_affect_other_policies(ext_client, auth, clock):
    first, second = active(ext_client), active(ext_client)
    first = created(override(ext_client, first))
    data = extension(ext_client, auth)
    assert data["blocked_domains"] == ["youtube.com"]
    assert blocked(data, "youtube.com", clock[0])
    assert read(ext_client, second) == second
    created(override(ext_client, second))
    data = extension(ext_client, auth)
    assert not blocked(data, "youtube.com", clock[0])
    assert not blocked(data, "m.youtube.com", clock[0])


def test_subdomain_override_leaves_the_rest_blocked(ext_client, auth, clock):
    created(override(ext_client, active(ext_client), domain="m.youtube.com"))
    data = extension(ext_client, auth)
    assert not blocked(data, "m.youtube.com", clock[0])
    assert not blocked(data, "a.m.youtube.com", clock[0])
    assert blocked(data, "youtube.com", clock[0])
    assert blocked(data, "music.youtube.com", clock[0])


def test_pause_ends_overrides_and_resume_does_not_revive(client, clock):
    policy = created(override(client, active(client)))
    paused = ok(act(client, policy, "pause"))
    assert paused["active_overrides"] == []
    assert ok(act(client, paused, "resume"))["active_overrides"] == []
    assert override_events()[-1] == (4, "policy.override_ended", "policy_paused")


def test_rule_edit_ends_overrides_but_rename_keeps_them(client, clock):
    policy = created(override(client, active(client)))
    renamed = ok(patch(client, policy, name="Renamed"))
    assert renamed["active_overrides"] == policy["active_overrides"]
    edited = ok(patch(client, renamed, rule_config={"domains": ["x.com"]}))
    assert (edited["status"], edited["active_overrides"]) == ("draft", [])
    assert override_events()[-1] == (5, "policy.override_ended", "rule_changed")


def test_concurrent_override_creation_is_stopped_by_compare_and_swap(client):
    policy = active(client)
    slow, fast = session(), session()
    slow.get(service.Policy, policy["id"])  # holds the old revision
    payload = OverrideCreate(revision=2, domain="youtube.com", reason="r", duration_minutes=5)
    service.create_override(fast, policy["id"], payload)
    with pytest.raises(ConflictError):
        service.create_override(slow, policy["id"], payload)
    assert len(session().scalars(select(PolicyOverride)).all()) == 1
    assert len(override_events()) == 1


def test_override_writes_require_json(client):
    policy = active(client)
    response = client.post(f"{URL}/{policy['id']}/overrides", content=b"{}")
    assert response.status_code == 422
