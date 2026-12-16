from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest

BASE = "/api/v1/goals"


def fields(response):
    return {d["field"] for d in response.json()["error"]["details"]}


# ---------- create / read ----------

def test_create_minimal_goal(client):
    r = client.post(BASE, json={"title": "Learn N5 kanji", "category": "japanese"})
    assert r.status_code == 201
    data = r.json()["data"]
    UUID(data["id"])
    assert data["title"] == "Learn N5 kanji"
    assert data["category"] == "japanese"
    assert data["status"] == "active"
    assert data["priority"] == 2
    assert data["description"] is None
    assert data["parent_goal_id"] is None
    assert data["target_date"] is None


def test_create_full_goal_and_timestamps_are_utc(client, make_goal):
    parent = make_goal(title="Parent")
    data = make_goal(
        title="Full",
        description="desc",
        category="english",
        priority=3,
        target_date="2027-03-01",
        parent_goal_id=parent["id"],
    )
    assert data["parent_goal_id"] == parent["id"]
    assert data["target_date"] == "2027-03-01"
    assert data["priority"] == 3
    created = datetime.fromisoformat(data["created_at"].replace("Z", "+00:00"))
    assert created.utcoffset() == timedelta(0)
    assert data["created_at"].endswith("Z")
    assert abs(datetime.now(timezone.utc) - created) < timedelta(seconds=30)


def test_title_is_trimmed(client):
    r = client.post(BASE, json={"title": "  Padded  ", "category": "academic"})
    assert r.status_code == 201
    assert r.json()["data"]["title"] == "Padded"


def test_get_goal(client, make_goal):
    goal = make_goal()
    r = client.get(f"{BASE}/{goal['id']}")
    assert r.status_code == 200
    assert r.json() == {"data": goal}


def test_get_unknown_goal_returns_404_envelope(client):
    r = client.get(f"{BASE}/{uuid4()}")
    assert r.status_code == 404
    assert r.json() == {"error": {"code": "NOT_FOUND", "message": "Goal not found."}}


def test_get_malformed_id_returns_422(client):
    r = client.get(f"{BASE}/not-a-uuid")
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
    assert fields(r) == {"goal_id"}


# ---------- validation ----------

def test_title_length_limits(client):
    ok = client.post(BASE, json={"title": "x" * 120, "category": "academic"})
    assert ok.status_code == 201
    too_long = client.post(BASE, json={"title": "x" * 121, "category": "academic"})
    assert too_long.status_code == 422
    assert fields(too_long) == {"title"}


@pytest.mark.parametrize("title", ["", "   "])
def test_empty_title_rejected(client, title):
    r = client.post(BASE, json={"title": title, "category": "academic"})
    assert r.status_code == 422
    assert fields(r) == {"title"}


def test_missing_required_fields(client):
    r = client.post(BASE, json={})
    assert r.status_code == 422
    assert fields(r) == {"title", "category"}


def test_invalid_category_rejected(client):
    r = client.post(BASE, json={"title": "t", "category": "physics"})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
    assert fields(r) == {"category"}


@pytest.mark.parametrize("priority", [0, 4, -1, "2", True, 1.5, None])
def test_invalid_priority_rejected(client, priority):
    r = client.post(BASE, json={"title": "t", "category": "english", "priority": priority})
    assert r.status_code == 422
    assert fields(r) == {"priority"}


@pytest.mark.parametrize("priority", [1, 2, 3])
def test_valid_priorities(client, priority):
    r = client.post(BASE, json={"title": "t", "category": "english", "priority": priority})
    assert r.status_code == 201


def test_status_cannot_be_set_on_create(client):
    r = client.post(BASE, json={"title": "t", "category": "english", "status": "completed"})
    assert r.status_code == 422
    assert fields(r) == {"status"}


def test_invalid_target_date_rejected(client):
    r = client.post(BASE, json={"title": "t", "category": "english", "target_date": "soon"})
    assert r.status_code == 422
    assert fields(r) == {"target_date"}


def test_validation_error_does_not_echo_input(client):
    r = client.post(BASE, json={"title": "t", "category": "SECRET-VALUE-123"})
    assert "SECRET-VALUE-123" not in r.text


# ---------- patch ----------

def test_patch_updates_fields_and_updated_at(client, make_goal):
    goal = make_goal(title="Old", description="keep me")
    r = client.patch(
        f"{BASE}/{goal['id']}",
        json={"title": "New", "priority": 1, "status": "completed", "target_date": "2027-01-01"},
    )
    assert r.status_code == 200
    data = r.json()["data"]
    assert data["title"] == "New"
    assert data["priority"] == 1
    assert data["status"] == "completed"
    assert data["target_date"] == "2027-01-01"
    assert data["description"] == "keep me"  # untouched
    assert data["created_at"] == goal["created_at"]
    assert data["updated_at"] > goal["updated_at"]


def test_patch_null_clears_nullable_fields(client, make_goal):
    parent = make_goal(title="P")
    goal = make_goal(description="d", target_date="2027-01-01", parent_goal_id=parent["id"])
    r = client.patch(
        f"{BASE}/{goal['id']}",
        json={"description": None, "target_date": None, "parent_goal_id": None},
    )
    assert r.status_code == 200
    data = r.json()["data"]
    assert data["description"] is None
    assert data["target_date"] is None
    assert data["parent_goal_id"] is None


@pytest.mark.parametrize("field", ["title", "category", "priority", "status"])
def test_patch_null_on_required_field_rejected(client, make_goal, field):
    goal = make_goal()
    r = client.patch(f"{BASE}/{goal['id']}", json={field: None})
    assert r.status_code == 422


def test_patch_empty_body_rejected(client, make_goal):
    goal = make_goal()
    r = client.patch(f"{BASE}/{goal['id']}", json={})
    assert r.status_code == 422
    assert r.json()["error"]["details"][0]["issue"] == "At least one field must be provided."


def test_patch_invalid_values_rejected(client, make_goal):
    goal = make_goal()
    url = f"{BASE}/{goal['id']}"
    assert client.patch(url, json={"status": "deleted"}).status_code == 422
    assert client.patch(url, json={"category": "physics"}).status_code == 422
    assert client.patch(url, json={"priority": 9}).status_code == 422
    assert client.patch(url, json={"title": "x" * 121}).status_code == 422
    assert client.patch(url, json={"id": str(uuid4())}).status_code == 422  # immutable field
    assert client.patch(url, json={"created_at": "2020-01-01T00:00:00Z"}).status_code == 422


def test_patch_unknown_goal_404(client):
    r = client.patch(f"{BASE}/{uuid4()}", json={"title": "x"})
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "NOT_FOUND"


# ---------- archive ----------

def test_archive_goal(client, make_goal):
    goal = make_goal()
    r = client.post(f"{BASE}/{goal['id']}/archive")
    assert r.status_code == 200
    data = r.json()["data"]
    assert data["status"] == "archived"
    assert data["updated_at"] > goal["updated_at"]
    # goal is kept (soft archive), not deleted
    assert client.get(f"{BASE}/{goal['id']}").json()["data"]["status"] == "archived"


def test_archive_twice_returns_409(client, make_goal):
    goal = make_goal()
    client.post(f"{BASE}/{goal['id']}/archive")
    r = client.post(f"{BASE}/{goal['id']}/archive")
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "CONFLICT"


def test_archive_unknown_goal_404(client):
    assert client.post(f"{BASE}/{uuid4()}/archive").status_code == 404


# ---------- hierarchy ----------

def test_create_with_nonexistent_parent_rejected(client):
    r = client.post(BASE, json={"title": "t", "category": "english", "parent_goal_id": str(uuid4())})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
    assert r.json()["error"]["details"] == [
        {"field": "parent_goal_id", "issue": "Parent goal does not exist."}
    ]


def test_create_with_malformed_parent_rejected(client):
    r = client.post(BASE, json={"title": "t", "category": "english", "parent_goal_id": "abc"})
    assert r.status_code == 422
    assert fields(r) == {"parent_goal_id"}


def test_patch_with_nonexistent_parent_rejected(client, make_goal):
    goal = make_goal()
    r = client.patch(f"{BASE}/{goal['id']}", json={"parent_goal_id": str(uuid4())})
    assert r.status_code == 422
    assert fields(r) == {"parent_goal_id"}


def test_goal_cannot_be_its_own_parent(client, make_goal):
    goal = make_goal()
    r = client.patch(f"{BASE}/{goal['id']}", json={"parent_goal_id": goal["id"]})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "INVALID_OPERATION"
    assert fields(r) == {"parent_goal_id"}


def test_circular_hierarchy_rejected(client, make_goal):
    a = make_goal(title="A")
    b = make_goal(title="B", parent_goal_id=a["id"])
    c = make_goal(title="C", parent_goal_id=b["id"])

    # direct cycle: A under B
    r = client.patch(f"{BASE}/{a['id']}", json={"parent_goal_id": b["id"]})
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "INVALID_OPERATION"
    # indirect cycle: A under C (A -> B -> C)
    r = client.patch(f"{BASE}/{a['id']}", json={"parent_goal_id": c["id"]})
    assert r.status_code == 400
    assert r.json()["error"]["message"] == "Circular goal hierarchy is not allowed."
    # nothing was changed
    assert client.get(f"{BASE}/{a['id']}").json()["data"]["parent_goal_id"] is None


def test_valid_reparenting_and_clearing(client, make_goal):
    a = make_goal(title="A")
    b = make_goal(title="B")
    c = make_goal(title="C", parent_goal_id=a["id"])
    r = client.patch(f"{BASE}/{c['id']}", json={"parent_goal_id": b["id"]})
    assert r.status_code == 200
    assert r.json()["data"]["parent_goal_id"] == b["id"]
    # moving a former ancestor below its former descendant's new parent is fine
    r = client.patch(f"{BASE}/{a['id']}", json={"parent_goal_id": c["id"]})
    assert r.status_code == 200


# ---------- list: filters + pagination ----------

def test_list_empty(client):
    r = client.get(BASE)
    assert r.status_code == 200
    assert r.json() == {"data": [], "meta": {"limit": 50, "offset": 0, "total": 0}}


def test_list_filters(client, make_goal):
    m1 = make_goal(title="m1", category="mathematics")
    m2 = make_goal(title="m2", category="mathematics")
    e1 = make_goal(title="e1", category="english")
    client.post(f"{BASE}/{m2['id']}/archive")
    client.patch(f"{BASE}/{e1['id']}", json={"status": "completed"})

    def ids(**params):
        r = client.get(BASE, params=params)
        assert r.status_code == 200
        return {g["id"] for g in r.json()["data"]}, r.json()["meta"]["total"]

    assert ids(category="mathematics") == ({m1["id"], m2["id"]}, 2)
    assert ids(category="english") == ({e1["id"]}, 1)
    assert ids(status="archived") == ({m2["id"]}, 1)
    assert ids(status="active") == ({m1["id"]}, 1)
    assert ids(status="completed") == ({e1["id"]}, 1)
    assert ids(category="mathematics", status="active") == ({m1["id"]}, 1)
    assert ids(category="japanese") == (set(), 0)
    assert len(ids()[0]) == 3  # no filter: archived goals are included


def test_list_pagination(client, make_goal):
    created = {make_goal(title=f"g{i}")["id"] for i in range(5)}

    page1 = client.get(BASE, params={"limit": 2, "offset": 0}).json()
    page2 = client.get(BASE, params={"limit": 2, "offset": 2}).json()
    page3 = client.get(BASE, params={"limit": 2, "offset": 4}).json()
    beyond = client.get(BASE, params={"limit": 2, "offset": 10}).json()

    assert page1["meta"] == {"limit": 2, "offset": 0, "total": 5}
    assert page2["meta"] == {"limit": 2, "offset": 2, "total": 5}
    assert [len(p["data"]) for p in (page1, page2, page3)] == [2, 2, 1]
    assert beyond["data"] == [] and beyond["meta"]["total"] == 5

    seen = [g["id"] for p in (page1, page2, page3) for g in p["data"]]
    assert len(seen) == len(set(seen)) == 5
    assert set(seen) == created


def test_list_order_is_newest_first(client, make_goal):
    first = make_goal(title="first")
    second = make_goal(title="second")
    ids = [g["id"] for g in client.get(BASE).json()["data"]]
    assert ids == [second["id"], first["id"]]


@pytest.mark.parametrize(
    "params",
    [
        {"limit": 0},
        {"limit": 101},
        {"limit": "abc"},
        {"offset": -1},
        {"category": "physics"},
        {"status": "deleted"},
    ],
)
def test_list_invalid_query_params(client, params):
    r = client.get(BASE, params=params)
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
