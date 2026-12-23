"""M5 Policy & Restriction Engine: lifecycle, validation, distribution, audit."""

from uuid import uuid4

import pytest
from sqlalchemy import select

from app.core.errors import ConflictError
from app.db.session import get_db
from app.main import app
from app.models.policy import AuditEvent, Policy
from app.services import policies as service
from app.services.policies import is_blocked

URL = "/api/v1/policies"
EXT = "/api/v1/extension/policies"


def body(**overrides):
    return {
        "name": "Focus",
        "rule_type": "block_domains",
        "rule_config": {"domains": ["youtube.com"]},
        **overrides,
    }


def create(client, **overrides):
    response = client.post(URL, json=body(**overrides))
    assert response.status_code == 201, response.text
    return response.json()["data"]


def act(client, policy, action, revision=None):
    return client.post(
        f"{URL}/{policy['id']}/{action}", json={"revision": revision or policy["revision"]}
    )


def ok(response):
    assert response.status_code == 200, response.text
    return response.json()["data"]


def patch(client, policy, **changes):
    return client.patch(f"{URL}/{policy['id']}", json={"revision": policy["revision"], **changes})


def session():
    return next(app.dependency_overrides[get_db]())


def actions():
    db = session()
    rows = db.scalars(select(AuditEvent)).all()
    return sorted((r.event_metadata["revision"], r.action) for r in rows)


def test_create_normalizes_and_starts_as_draft(client):
    policy = create(
        client,
        name="  Focus  ",
        description="   ",
        rule_config={"domains": [" YouTube.com. ", "youtube.com", "bücher.example"]},
    )
    assert policy["name"] == "Focus"
    assert policy["description"] is None
    assert policy["rule_config"] == {"domains": ["youtube.com", "xn--bcher-kva.example"]}
    assert (policy["status"], policy["revision"], policy["approved_at"]) == ("draft", 1, None)
    assert policy["created_by"] == "user"
    assert policy["created_at"].endswith("Z")
    assert ok(client.get(f"{URL}/{policy['id']}")) == policy


def test_create_normalizes_idna2008_unicode_consistently(client):
    policy = create(
        client,
        name="Unicode",
        rule_config={
            "domains": [
                "faß.de",
                "bücher.example",
                "XN--BCHER-KVA.EXAMPLE",
                "βόλος.example",
            ]
        },
    )
    assert policy["rule_config"]["domains"] == [
        "xn--fa-hia.de",
        "xn--bcher-kva.example",
        "xn--nxasmm1c.example",
    ]


@pytest.mark.parametrize(
    "overrides",
    [
        {"name": "  "},
        {"name": "x" * 121},
        {"description": "x" * 2001},
        {"rule_type": "allow_domains"},
        {"rule_config": {"domains": []}},
        {"rule_config": {"domains": [f"d{i}.example" for i in range(101)]}},
        {"rule_config": {"domains": ["https://youtube.com/watch"]}},
        {"rule_config": {"domains": ["*.youtube.com"]}},
        {"rule_config": {"domains": ["localhost"]}},
        {"rule_config": {"domains": ["127.0.0.1"]}},
        {"rule_config": {"domains": ["ex\u200dample.example"]}},
        {"rule_config": {"domains": ["a.com"], "extra": 1}},
        {"status": "active"},
        {"created_by": "ai"},
        {"approved_at": "2026-01-01T00:00:00Z"},
    ],
)
def test_invalid_create_is_rejected_and_stores_nothing(client, overrides):
    response = client.post(URL, json=body(**overrides))
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert client.get(URL).json()["meta"]["total"] == 0
    assert actions() == []


def test_limits_are_inclusive(client):
    domains = [f"d{i}.example" for i in range(100)]
    create(client, name="x" * 120, description="x" * 2000, rule_config={"domains": domains})


def test_lifecycle_and_audit(client):
    policy = create(client)
    policy = ok(act(client, policy, "approve"))
    assert (policy["status"], policy["revision"]) == ("active", 2)
    approved_at = policy["approved_at"]
    assert approved_at
    policy = ok(act(client, policy, "pause"))
    assert (policy["status"], policy["approved_at"]) == ("paused", approved_at)
    policy = ok(act(client, policy, "resume"))
    assert (policy["status"], policy["approved_at"]) == ("active", approved_at)
    assert actions() == [
        (1, "policy.created"),
        (2, "policy.approved"),
        (3, "policy.paused"),
        (4, "policy.resumed"),
    ]


@pytest.mark.parametrize(
    "setup,action",
    [
        ([], "pause"),
        ([], "resume"),
        (["approve"], "approve"),
        (["approve"], "resume"),
        (["approve", "pause"], "approve"),
        (["approve", "pause"], "pause"),
    ],
)
def test_invalid_transitions(client, setup, action):
    policy = create(client)
    for step in setup:
        policy = ok(act(client, policy, step))
    response = act(client, policy, action)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_OPERATION"
    assert ok(client.get(f"{URL}/{policy['id']}")) == policy
    assert len(actions()) == 1 + len(setup)


def test_stale_revision_cannot_approve_or_edit(client):
    draft = create(client)
    ok(patch(client, draft, rule_config={"domains": ["x.com"]}))
    for response in (act(client, draft, "approve"), patch(client, draft, name="other")):
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "CONFLICT"
    current = ok(client.get(f"{URL}/{draft['id']}"))
    assert (current["status"], current["revision"], current["name"]) == ("draft", 2, "Focus")


@pytest.mark.parametrize("steps", [["approve"], ["approve", "pause"]])
def test_rule_edit_requires_new_approval(client, steps):
    policy = create(client)
    for step in steps:
        policy = ok(act(client, policy, step))
    edited = ok(patch(client, policy, rule_config={"domains": ["x.com"]}))
    assert (edited["status"], edited["approved_at"]) == ("draft", None)


def test_metadata_edit_keeps_approval_and_noop_changes_nothing(client):
    policy = ok(act(client, create(client, description="d"), "approve"))
    renamed = ok(patch(client, policy, name="Renamed", description=None))
    assert (renamed["status"], renamed["revision"], renamed["description"]) == ("active", 3, None)
    assert renamed["approved_at"] == policy["approved_at"]
    same = ok(patch(client, renamed, rule_config={"domains": ["YOUTUBE.com"]}, name="Renamed"))
    assert same == renamed
    assert len(actions()) == 3


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"revision": 0},
        {"revision": "1"},
        {"revision": 1, "name": None},
        {"revision": 1, "rule_type": None},
        {"revision": 1, "rule_config": None},
        {"revision": 1, "status": "active"},
    ],
)
def test_invalid_patch(client, payload):
    policy = create(client)
    assert client.patch(f"{URL}/{policy['id']}", json=payload).status_code == 422


@pytest.mark.parametrize("content_type", [None, "text/plain", "application/x-www-form-urlencoded"])
def test_writes_require_json_content_type(client, content_type):
    policy = create(client)
    headers = {"Content-Type": content_type} if content_type else {}
    response = client.post(
        f"{URL}/{policy['id']}/approve", content=b'{"revision":1}', headers=headers
    )
    assert response.status_code == 422
    assert ok(client.get(f"{URL}/{policy['id']}"))["status"] == "draft"


def test_not_found_and_bad_id(client):
    missing = {"id": str(uuid4()), "revision": 1}
    assert client.get(f"{URL}/{missing['id']}").status_code == 404
    assert act(client, missing, "approve").status_code == 404
    assert patch(client, missing, name="x").status_code == 404
    assert client.get(f"{URL}/nope").status_code == 422


def test_list_filter_and_pagination(client):
    first = create(client, name="first")
    create(client, name="second")
    ok(act(client, first, "approve"))
    page = client.get(URL, params={"limit": 1}).json()
    assert page["meta"] == {"limit": 1, "offset": 0, "total": 2}
    assert page["data"][0]["name"] == "second"
    active = client.get(URL, params={"status": "active"}).json()
    assert [p["name"] for p in active["data"]] == ["first"]
    assert client.get(URL, params={"status": "archived"}).status_code == 422
    assert client.get(URL, params={"limit": 101}).status_code == 422


def test_extension_receives_only_active_policies(ext_client, auth):
    def fetch():
        response = ext_client.get(EXT, headers=auth)
        assert response.headers["cache-control"] == "no-store"
        return ok(response)

    empty = fetch()
    assert empty["policies"] == [] and empty["blocked_domains"] == []

    create(ext_client, name="draft")
    paused = ok(act(ext_client, create(ext_client, name="paused"), "approve"))
    ok(act(ext_client, paused, "pause"))
    assert fetch()["snapshot"] == empty["snapshot"]

    for domains in (["youtube.com", "x.com"], ["x.com", "pinterest.com"]):
        ok(act(ext_client, create(ext_client, rule_config={"domains": domains}), "approve"))
    result = fetch()
    assert len(result["policies"]) == 2
    assert result["blocked_domains"] == ["pinterest.com", "x.com", "youtube.com"]
    assert result["snapshot"] != empty["snapshot"]
    assert fetch()["snapshot"] == result["snapshot"]


def test_ai_draft_is_never_distributed(ext_client, auth):
    db = session()
    db.add(
        Policy(
            name="ai",
            status="draft",
            rule_type="block_domains",
            rule_config={"domains": ["a.com"]},
            created_by="ai",
        )
    )
    db.commit()
    assert ok(ext_client.get(EXT, headers=auth))["policies"] == []


def test_extension_auth(ext_client, auth):
    assert ext_client.get(EXT).status_code == 401
    assert ext_client.get(EXT, headers={"Authorization": "Bearer wrong"}).status_code == 401
    bad_origin = {**auth, "Origin": "http://127.0.0.1:5173"}
    assert ext_client.get(EXT, headers=bad_origin).status_code == 403
    assert ext_client.get(EXT, headers={**auth, "Host": "evil.example"}).status_code == 403


def test_extension_disabled_without_token(unconfigured_ext_client, auth):
    assert unconfigured_ext_client.get(EXT, headers=auth).status_code == 503


def test_persists_across_sessions(client):
    policy = ok(act(client, create(client), "approve"))
    stored = session().get(Policy, policy["id"])
    assert (stored.status, stored.revision) == ("active", 2)


@pytest.mark.parametrize(
    "host,expected",
    [
        ("youtube.com", True),
        ("m.youtube.com", True),
        ("a.b.youtube.com", True),
        ("notyoutube.com", False),
        ("youtube.com.evil.example", False),
        ("youtube.co", False),
    ],
)
def test_matching_boundaries(host, expected):
    assert is_blocked(host, ["youtube.com"]) is expected


def test_subdomain_rule_does_not_block_parent():
    assert not is_blocked("youtube.com", ["m.youtube.com"])


def test_concurrent_write_loses_at_the_database_not_just_the_precheck(client):
    """Both writers read revision 1; only the compare-and-swap stops the second."""
    policy_id = create(client)["id"]
    slow, fast = session(), session()
    stale_row = slow.get(Policy, policy_id)
    service.transition_policy(fast, policy_id, "approve", 1)
    with pytest.raises(ConflictError):
        service._apply(slow, stale_row, 1, {"name": "late"}, "policy.updated")
    stored = session().get(Policy, policy_id)
    assert (stored.name, stored.status, stored.revision) == ("Focus", "active", 2)
    assert actions() == [(1, "policy.created"), (2, "policy.approved")]
