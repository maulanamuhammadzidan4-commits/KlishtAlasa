"""M4 manual achievements: CRUD, validation, associations, summary, separation."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import delete, event, select

from app.db.session import get_db
from app.db.types import utcnow
from app.main import app
from app.models.achievement import Achievement
from app.models.activity import ActivityEvent
from app.models.goal import Goal

API = "/api/v1/achievements"
# Fixed past anchor (Mon 2025-03-03) so bucket tests are deterministic on any clock.
D = "2025-03-{:02d}T{}Z".format


def body(**kw):
    return {"category": "mathematics", "title": "Practice set", "achieved_at": "2025-03-05T10:00:00Z", **kw}


def post(client, **kw):
    return client.post(API, json=body(**kw))


def make(client, **kw):
    r = post(client, **kw)
    assert r.status_code == 201, r.text
    return r.json()["data"]


def err(r, status=422):
    assert r.status_code == status, r.text
    return r.json()["error"]


def fields(r):
    return {d["field"] for d in err(r)["details"]}


def session():
    return next(app.dependency_overrides[get_db]())


# ---------------------------------------------------------------- create / read

def test_m4_full_crud_and_summary_workflow(client, make_goal):
    """Exercise the real M4 API contract as one create/read/update/summary/delete workflow."""
    goal = make_goal(category="mathematics")
    create = client.post(
        API,
        json={
            "goal_id": goal["id"],
            "category": "mathematics",
            "title": "Quadratic practice",
            "description": "Solved a timed set.",
            "quantity": 20,
            "unit": "questions",
            "score": 16,
            "score_max": 20,
            "achieved_at": "2025-03-05T10:00:00Z",
        },
    )
    assert create.status_code == 201, create.text
    achievement = create.json()["data"]

    read = client.get(f"{API}/{achievement['id']}")
    assert read.status_code == 200
    assert read.json()["data"] == achievement

    update = client.patch(
        f"{API}/{achievement['id']}",
        json={"title": "Quadratic practice updated", "quantity": 24, "score": 18},
    )
    assert update.status_code == 200, update.text
    updated = update.json()["data"]
    assert updated["title"] == "Quadratic practice updated"
    assert updated["quantity"] == 24.0
    assert updated["unit"] == "questions"
    assert updated["score"] == 18.0
    assert updated["score_max"] == 20.0

    summary = client.get(
        f"{API}/summary",
        params={
            "start_at": "2025-03-01T00:00:00Z",
            "end_at": "2025-04-01T00:00:00Z",
            "category": "mathematics",
            "goal_id": goal["id"],
            "bucket": "week",
            "timezone": "UTC",
        },
    )
    assert summary.status_code == 200, summary.text
    data = summary.json()["data"]
    assert data["total_achievements"] == 1
    assert data["by_category"][0]["quantities"] == [
        {"unit": "questions", "total": 24.0, "entries": 1}
    ]
    assert data["by_category"][0]["scores"]["total_score"] == 18.0
    assert data["by_category"][0]["scores"]["score_ratio"] == 0.9

    delete = client.delete(f"{API}/{achievement['id']}")
    assert delete.status_code == 204
    assert delete.content == b""
    assert client.get(f"{API}/{achievement['id']}").status_code == 404
    assert client.delete(f"{API}/{achievement['id']}").status_code == 404

def test_create_minimal_defaults_to_nulls(client):
    r = post(client)
    assert r.status_code == 201
    a = r.json()["data"]
    assert a["goal_id"] is a["description"] is a["quantity"] is a["unit"] is a["score"] is a["score_max"] is None
    assert a["achieved_at"] == "2025-03-05T10:00:00Z" and a["created_at"] and a["updated_at"]
    assert client.get(f"{API}/{a['id']}").json()["data"] == a


def test_create_full_and_numeric_serialization(client, make_goal):
    g = make_goal()
    a = make(client, goal_id=g["id"], description="  Solved a set.  ", quantity=20, unit=" questions ",
             score=16, score_max=20, title="  Quadratics  ")
    assert (a["quantity"], a["score"], a["score_max"]) == (20.0, 16.0, 20.0)
    assert a["unit"] == "questions" and a["title"] == "Quadratics" and a["description"] == "Solved a set."
    assert a["goal_id"] == g["id"]


def test_timezone_offset_is_normalized_to_utc(client):
    a = make(client, achieved_at="2025-03-05T17:00:00+07:00")
    assert a["achieved_at"] == "2025-03-05T10:00:00Z"


def test_blank_description_becomes_null(client):
    assert make(client, description="   ")["description"] is None


@pytest.mark.parametrize(
    "patch,field",
    [
        ({"category": "history"}, "category"),
        ({"category": None}, "category"),
        ({"title": ""}, "title"),
        ({"title": "  "}, "title"),
        ({"title": "x" * 121}, "title"),
        ({"description": "x" * 2001}, "description"),
        ({"achieved_at": "2025-03-05T10:00:00"}, "achieved_at"),  # naive
        ({"achieved_at": "not a date"}, "achieved_at"),
        ({"achieved_at": "1999-12-31T23:59:59Z"}, "achieved_at"),  # too old
        ({"achieved_at": (datetime.now(UTC) + timedelta(hours=1)).isoformat()}, "achieved_at"),  # future
        ({"quantity": 0, "unit": "q"}, "quantity"),
        ({"quantity": -1, "unit": "q"}, "quantity"),
        ({"quantity": "20", "unit": "q"}, "quantity"),
        ({"quantity": True, "unit": "q"}, "quantity"),
        ({"quantity": 1e9 + 1, "unit": "q"}, "quantity"),
        ({"quantity": 5}, "unit"),  # pair
        ({"unit": "q"}, "unit"),  # pair
        ({"quantity": 5, "unit": ""}, "unit"),
        ({"quantity": 5, "unit": "u" * 31}, "unit"),
        ({"score": -1, "score_max": 10}, "score"),
        ({"score": 3}, "score_max"),  # pair
        ({"score_max": 10}, "score_max"),  # pair
        ({"score": 11, "score_max": 10}, "score_max"),  # exceeds
        ({"score": 1, "score_max": 0}, "score_max"),
        ({"score": "1", "score_max": 10}, "score"),
        ({"goal_id": "nope"}, "goal_id"),
        ({"task_id": str(uuid4())}, "task_id"),  # deferred: unknown field
        ({"id": str(uuid4())}, "id"),
        ({"created_at": "2025-01-01T00:00:00Z"}, "created_at"),
    ],
)
def test_create_validation_rejected_with_field_details(client, patch, field):
    r = client.post(API, json={**body(), **patch})
    assert field in fields(r)
    assert err(r)["code"] == "VALIDATION_ERROR"
    assert client.get(API).json()["meta"]["total"] == 0


def test_required_fields_missing(client):
    r = client.post(API, json={})
    assert {"category", "title", "achieved_at"} <= fields(r)
    assert client.post(API, content="not json", headers={"content-type": "application/json"}).status_code == 422


def test_non_finite_numbers_rejected(client):
    for raw in ('{"quantity": NaN, "unit": "q"}', '{"quantity": Infinity, "unit": "q"}'):
        payload = '{"category":"mathematics","title":"t","achieved_at":"2025-03-05T10:00:00Z",' + raw[1:]
        r = client.post(API, content=payload, headers={"content-type": "application/json"})
        assert r.status_code == 422


def test_future_skew_of_a_few_minutes_is_tolerated(client):
    near = (datetime.now(UTC) + timedelta(minutes=2)).isoformat()
    assert post(client, achieved_at=near).status_code == 201


# ---------------------------------------------------------------- associations

def test_goal_must_exist_and_not_be_archived(client, make_goal):
    assert fields(post(client, goal_id=str(uuid4()))) == {"goal_id"}
    g = make_goal()
    client.post(f"/api/v1/goals/{g['id']}/archive")
    r = post(client, goal_id=g["id"])
    assert err(r)["details"] == [{"field": "goal_id", "issue": "Goal is archived."}]
    done = make_goal()
    client.patch(f"/api/v1/goals/{done['id']}", json={"status": "completed"})
    assert post(client, goal_id=done["id"]).status_code == 201  # completed goals are fine


def test_category_is_independent_of_goal_category(client, make_goal):
    g = make_goal(category="english")
    assert make(client, goal_id=g["id"], category="japanese")["category"] == "japanese"


def test_existing_link_survives_goal_archive_and_other_patches(client, make_goal):
    g = make_goal()
    a = make(client, goal_id=g["id"])
    client.post(f"/api/v1/goals/{g['id']}/archive")
    r = client.patch(f"{API}/{a['id']}", json={"title": "Renamed"})
    assert r.status_code == 200 and r.json()["data"]["goal_id"] == g["id"]
    # but a NEW association to an archived goal is rejected
    other = make(client)
    assert client.patch(f"{API}/{other['id']}", json={"goal_id": g["id"]}).status_code == 422


def test_goal_deletion_sets_goal_id_null_and_keeps_evidence(client, make_goal):
    g = make_goal()
    a = make(client, goal_id=g["id"])
    db = session()
    db.execute(delete(Goal).where(Goal.id == g["id"]))
    db.commit()
    got = client.get(f"{API}/{a['id']}").json()["data"]
    assert got["goal_id"] is None and got["title"] == a["title"]


# ---------------------------------------------------------------- read / 404

def test_read_not_found_and_bad_uuid(client):
    assert err(client.get(f"{API}/{uuid4()}"), 404)["code"] == "NOT_FOUND"
    assert client.get(f"{API}/not-a-uuid").status_code == 422
    assert client.patch(f"{API}/{uuid4()}", json={"title": "x"}).status_code == 404
    assert client.delete(f"{API}/{uuid4()}").status_code == 404
    assert client.delete(f"{API}/not-a-uuid").status_code == 422


# ---------------------------------------------------------------- list

def test_list_order_filters_pagination(client, make_goal):
    g = make_goal()
    a1 = make(client, achieved_at=D(1, "08:00:00"), title="a1")
    a2 = make(client, achieved_at=D(3, "08:00:00"), title="a2", category="english", goal_id=g["id"])
    a3 = make(client, achieved_at=D(2, "08:00:00"), title="a3")
    r = client.get(API).json()
    assert [x["title"] for x in r["data"]] == ["a2", "a3", "a1"]  # achieved_at desc
    assert r["meta"] == {"limit": 50, "offset": 0, "total": 3}
    assert [x["title"] for x in client.get(f"{API}?category=english").json()["data"]] == ["a2"]
    assert [x["title"] for x in client.get(f"{API}?goal_id={g['id']}").json()["data"]] == ["a2"]
    assert client.get(f"{API}?goal_id={uuid4()}").json()["data"] == []
    page = client.get(f"{API}?limit=2&offset=1").json()
    assert [x["title"] for x in page["data"]] == ["a3", "a1"] and page["meta"]["total"] == 3
    assert a1 and a3


def test_list_period_is_half_open(client):
    make(client, achieved_at=D(1, "00:00:00"), title="at-start")
    make(client, achieved_at=D(2, "00:00:00"), title="at-end")
    r = client.get(API, params={"start_at": "2025-03-01T00:00:00Z", "end_at": "2025-03-02T00:00:00Z"})
    assert [x["title"] for x in r.json()["data"]] == ["at-start"]
    assert r.json()["meta"]["total"] == 1


@pytest.mark.parametrize(
    "query",
    ["limit=0", "limit=101", "offset=-1", "category=history", "goal_id=x", "start_at=2025-03-01T00:00:00",
     "end_at=2025-03-01", "start_at=2025-03-02T00:00:00Z&end_at=2025-03-02T00:00:00Z",
     "start_at=2025-03-03T00:00:00Z&end_at=2025-03-02T00:00:00Z"],
)
def test_list_invalid_query(client, query):
    assert client.get(f"{API}?{query}").status_code == 422


def test_list_max_limit_accepted(client):
    assert client.get(f"{API}?limit=100").json()["meta"]["limit"] == 100


# ---------------------------------------------------------------- patch

def test_patch_changes_only_sent_fields_and_bumps_updated_at(client):
    a = make(client, description="d", quantity=5, unit="q")
    r = client.patch(f"{API}/{a['id']}", json={"title": "New"})
    n = r.json()["data"]
    assert r.status_code == 200 and n["title"] == "New"
    assert {k: v for k, v in n.items() if k not in ("title", "updated_at")} == {
        k: v for k, v in a.items() if k not in ("title", "updated_at")}
    assert n["updated_at"] >= a["updated_at"]


def test_patch_empty_body_and_unknown_fields_rejected(client):
    a = make(client)
    assert client.patch(f"{API}/{a['id']}", json={}).status_code == 422
    assert client.patch(f"{API}/{a['id']}", json={"task_id": str(uuid4())}).status_code == 422
    assert client.patch(f"{API}/{a['id']}", json={"id": str(uuid4())}).status_code == 422


@pytest.mark.parametrize("name", ["category", "title", "achieved_at"])
def test_patch_null_not_allowed_for_required(client, name):
    a = make(client)
    assert client.patch(f"{API}/{a['id']}", json={name: None}).status_code == 422
    assert client.get(f"{API}/{a['id']}").json()["data"] == a


def test_patch_null_clears_description_and_goal(client, make_goal):
    g = make_goal()
    a = make(client, description="d", goal_id=g["id"])
    n = client.patch(f"{API}/{a['id']}", json={"description": None, "goal_id": None}).json()["data"]
    assert n["description"] is None and n["goal_id"] is None
    assert client.patch(f"{API}/{a['id']}", json={"description": ""}).json()["data"]["description"] is None


def test_patch_pair_null_semantics(client):
    a = make(client, quantity=5, unit="q", score=1, score_max=2)
    url = f"{API}/{a['id']}"
    for bad in ({"quantity": None}, {"unit": None}, {"score": None}, {"score_max": None}):
        assert client.patch(url, json=bad).status_code == 422, bad
    assert client.get(url).json()["data"]["quantity"] == 5.0  # untouched
    n = client.patch(url, json={"quantity": None, "unit": None}).json()["data"]
    assert n["quantity"] is None and n["unit"] is None and n["score"] == 1.0
    n = client.patch(url, json={"score": None, "score_max": None}).json()["data"]
    assert n["score"] is None and n["score_max"] is None


def test_patch_adds_pairs_and_changes_one_member(client):
    a = make(client)
    url = f"{API}/{a['id']}"
    assert client.patch(url, json={"quantity": 3}).status_code == 422  # no unit yet
    n = client.patch(url, json={"quantity": 3, "unit": "pages"}).json()["data"]
    assert (n["quantity"], n["unit"]) == (3.0, "pages")
    assert client.patch(url, json={"quantity": 4}).json()["data"]["unit"] == "pages"  # only one member sent
    assert client.patch(url, json={"unit": "chapters"}).json()["data"]["quantity"] == 4.0


def test_patch_validates_merged_score(client):
    a = make(client, score=8, score_max=10)
    url = f"{API}/{a['id']}"
    r = client.patch(url, json={"score_max": 5})  # below stored score
    assert "score_max" in fields(r)
    assert client.patch(url, json={"score": 11}).status_code == 422
    assert client.get(url).json()["data"]["score_max"] == 10.0
    assert client.patch(url, json={"score": 5, "score_max": 5}).status_code == 200


def test_patch_time_rules_apply_only_when_achieved_at_is_sent(client):
    a = make(client)
    url = f"{API}/{a['id']}"
    future = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    assert client.patch(url, json={"achieved_at": future}).status_code == 422
    assert client.patch(url, json={"achieved_at": "1999-01-01T00:00:00Z"}).status_code == 422
    assert client.patch(url, json={"achieved_at": "2025-03-06T10:00:00Z"}).json()["data"]["achieved_at"] == "2025-03-06T10:00:00Z"
    # A legacy row with an old date can still be edited without touching achieved_at.
    db = session()
    row = db.get(Achievement, a["id"])
    row.achieved_at = datetime(1990, 1, 1, tzinfo=UTC)
    db.commit()
    assert client.patch(url, json={"title": "ok"}).status_code == 200


def test_patch_goal_checks(client, make_goal):
    a = make(client)
    url = f"{API}/{a['id']}"
    assert fields(client.patch(url, json={"goal_id": str(uuid4())})) == {"goal_id"}
    g = make_goal()
    assert client.patch(url, json={"goal_id": g["id"]}).json()["data"]["goal_id"] == g["id"]


# ---------------------------------------------------------------- delete

def test_delete_is_permanent_204(client, make_goal):
    g = make_goal()
    a = make(client, goal_id=g["id"])
    r = client.delete(f"{API}/{a['id']}")
    assert r.status_code == 204 and r.content == b""
    assert client.get(f"{API}/{a['id']}").status_code == 404
    assert client.delete(f"{API}/{a['id']}").status_code == 404
    assert client.get(f"/api/v1/goals/{g['id']}").status_code == 200  # goal untouched


# ---------------------------------------------------------------- summary

def summary(client, **q):
    params = {"start_at": "2025-03-01T00:00:00Z", "end_at": "2025-04-01T00:00:00Z", **q}
    r = client.get(f"{API}/summary", params=params)
    assert r.status_code == 200, r.text
    return r.json()["data"]


def test_summary_empty_period_is_zero_filled(client):
    s = summary(client)
    assert s["basis"] == "manual_achievements" and "not proof of mastery" in s["note"]
    assert s["total_achievements"] == 0 and s["buckets"] is None and s["bucket"] == "none"
    assert [c["category"] for c in s["by_category"]] == ["mathematics", "english", "japanese", "academic", "discipline"]
    assert all(c["achievements"] == 0 and c["quantities"] == [] and c["scores"] is None for c in s["by_category"])
    assert s["period"] == {"start_at": "2025-03-01T00:00:00Z", "end_at": "2025-04-01T00:00:00Z"}
    assert s["filters"] == {"category": None, "goal_id": None} and s["timezone"] == "UTC"


def test_summary_counts_quantities_scores_and_period(client):
    make(client, quantity=20, unit="questions", score=16, score_max=20)
    make(client, quantity=40, unit="questions", score=15, score_max=20, achieved_at=D(6, "10:00:00"))
    make(client, quantity=12, unit="pages", achieved_at=D(7, "10:00:00"))
    make(client, category="english", quantity=10, unit="questions", achieved_at=D(8, "10:00:00"))
    make(client, category="english", achieved_at=D(9, "10:00:00"))  # no evidence fields at all
    make(client, achieved_at="2025-04-01T00:00:00Z")  # end boundary: excluded (half-open)
    make(client, achieved_at="2025-02-28T23:59:59Z")  # before start: excluded
    s = summary(client)
    by = {c["category"]: c for c in s["by_category"]}
    assert s["total_achievements"] == 5 == sum(c["achievements"] for c in s["by_category"])
    m = by["mathematics"]
    assert m["achievements"] == 3
    # sums only within the same unit; sorted by unit
    assert m["quantities"] == [{"unit": "pages", "total": 12.0, "entries": 1},
                               {"unit": "questions", "total": 60.0, "entries": 2}]
    assert m["scores"] == {"entries": 2, "total_score": 31.0, "total_score_max": 40.0, "score_ratio": 0.775}
    # same unit in another category is NOT merged into mathematics
    assert by["english"]["quantities"] == [{"unit": "questions", "total": 10.0, "entries": 1}]
    assert by["english"]["achievements"] == 2 and by["english"]["scores"] is None
    assert by["japanese"]["achievements"] == 0


def test_summary_unscored_entries_not_counted_as_zero(client):
    make(client, score=9, score_max=10)
    make(client)  # unscored
    sc = summary(client)["by_category"][0]["scores"]
    assert sc == {"entries": 1, "total_score": 9.0, "total_score_max": 10.0, "score_ratio": 0.9}


def test_summary_ratio_rounding_and_total_rounding(client):
    make(client, score=1, score_max=3)
    sc = summary(client)["by_category"][0]["scores"]
    assert sc["score_ratio"] == 0.3333
    make(client, quantity=0.1, unit="x")
    make(client, quantity=0.2, unit="x")
    q = summary(client)["by_category"][0]["quantities"][0]
    assert q["total"] == 0.3  # float noise removed by rounding


def test_summary_category_and_goal_filters(client, make_goal):
    g = make_goal()
    make(client, goal_id=g["id"], quantity=5, unit="q")
    make(client)
    make(client, category="english", goal_id=g["id"])
    s = summary(client, category="english")
    assert [c["category"] for c in s["by_category"]] == ["english"]
    assert s["total_achievements"] == 1 and s["filters"]["category"] == "english"
    s = summary(client, goal_id=g["id"])
    assert s["total_achievements"] == 2 and s["filters"]["goal_id"] == g["id"]
    assert summary(client, goal_id=str(uuid4()))["total_achievements"] == 0
    s = summary(client, category="mathematics", goal_id=g["id"])
    assert s["total_achievements"] == 1 and s["by_category"][0]["quantities"][0]["total"] == 5.0


def test_summary_day_buckets_zero_filled(client):
    make(client, achieved_at=D(3, "00:00:00"))
    make(client, achieved_at=D(3, "23:59:59"))
    make(client, achieved_at=D(5, "12:00:00"))
    s = summary(client, start_at="2025-03-03T00:00:00Z", end_at="2025-03-07T00:00:00Z", bucket="day")
    assert s["buckets"] == [
        {"start_date": "2025-03-03", "achievements": 2},
        {"start_date": "2025-03-04", "achievements": 0},
        {"start_date": "2025-03-05", "achievements": 1},
        {"start_date": "2025-03-06", "achievements": 0},
    ]
    assert sum(b["achievements"] for b in s["buckets"]) == s["total_achievements"] == 3


def test_summary_week_buckets_start_on_monday(client):
    make(client, achieved_at=D(2, "12:00:00"))  # Sunday  -> week of Mon 2025-02-24
    make(client, achieved_at=D(3, "12:00:00"))  # Monday  -> week of 2025-03-03
    make(client, achieved_at=D(9, "12:00:00"))  # Sunday  -> same week as 03-03
    make(client, achieved_at=D(10, "12:00:00"))  # Monday -> week of 2025-03-10
    s = summary(client, start_at="2025-03-02T00:00:00Z", end_at="2025-03-12T00:00:00Z", bucket="week")
    assert s["buckets"] == [
        {"start_date": "2025-02-24", "achievements": 1},
        {"start_date": "2025-03-03", "achievements": 2},
        {"start_date": "2025-03-10", "achievements": 1},
    ]


def test_summary_month_buckets_across_year_boundary(client):
    make(client, achieved_at="2024-12-31T12:00:00Z")
    make(client, achieved_at="2025-01-01T12:00:00Z")
    make(client, achieved_at="2025-03-15T12:00:00Z")
    s = summary(client, start_at="2024-12-15T00:00:00Z", end_at="2025-03-20T00:00:00Z", bucket="month")
    assert s["buckets"] == [
        {"start_date": "2024-12-01", "achievements": 1},
        {"start_date": "2025-01-01", "achievements": 1},
        {"start_date": "2025-02-01", "achievements": 0},
        {"start_date": "2025-03-01", "achievements": 1},
    ]


def test_summary_timezone_moves_achievements_across_local_midnight(client):
    make(client, achieved_at="2025-03-04T20:00:00Z")  # 03:00 on Mar 5 in Jakarta (UTC+7)
    q = dict(start_at="2025-03-04T00:00:00Z", end_at="2025-03-07T00:00:00Z", bucket="day")
    utc = {b["start_date"]: b["achievements"] for b in summary(client, **q)["buckets"]}
    jkt_s = summary(client, timezone="Asia/Jakarta", **q)
    jkt = {b["start_date"]: b["achievements"] for b in jkt_s["buckets"]}
    assert utc["2025-03-04"] == 1 and utc["2025-03-05"] == 0
    assert jkt["2025-03-05"] == 1 and jkt["2025-03-04"] == 0
    assert jkt_s["timezone"] == "Asia/Jakarta" and jkt_s["total_achievements"] == 1
    # timezone only affects buckets, not which achievements are in the period
    assert summary(client, timezone="Asia/Jakarta", **{**q, "bucket": "none"})["total_achievements"] == 1


@pytest.mark.parametrize(
    "q",
    [
        {"start_at": "2025-03-01T00:00:00Z"},  # end missing
        {"end_at": "2025-03-01T00:00:00Z"},
        {"start_at": "2025-03-01T00:00:00", "end_at": "2025-04-01T00:00:00Z"},
        {"start_at": "2025-03-02T00:00:00Z", "end_at": "2025-03-01T00:00:00Z"},
        {"start_at": "2025-03-01T00:00:00Z", "end_at": "2025-03-01T00:00:00Z"},
        {"start_at": "2025-03-01T00:00:00Z", "end_at": "2026-03-04T00:00:00Z"},  # 368 days
        {"start_at": "2025-03-01T00:00:00Z", "end_at": "2025-04-01T00:00:00Z", "bucket": "year"},
        {"start_at": "2025-03-01T00:00:00Z", "end_at": "2025-04-01T00:00:00Z", "timezone": "Mars/Base"},
        {"start_at": "2025-03-01T00:00:00Z", "end_at": "2025-04-01T00:00:00Z", "timezone": "../etc/passwd"},
        {"start_at": "2025-03-01T00:00:00Z", "end_at": "2025-04-01T00:00:00Z", "category": "x"},
        {"start_at": "2025-03-01T00:00:00Z", "end_at": "2025-04-01T00:00:00Z", "goal_id": "x"},
    ],
)
def test_summary_invalid_query(client, q):
    r = client.get(f"{API}/summary", params=q)
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"


def test_summary_period_limit_is_366_days_inclusive(client):
    q = {"start_at": "2025-01-01T00:00:00Z", "end_at": "2026-01-02T00:00:00Z", "bucket": "day"}  # exactly 366 days
    r = client.get(f"{API}/summary", params=q)
    assert r.status_code == 200 and len(r.json()["data"]["buckets"]) == 366


def test_summary_route_is_not_shadowed_by_id_route(client):
    r = client.get(f"{API}/summary", params={"start_at": "2025-03-01T00:00:00Z", "end_at": "2025-04-01T00:00:00Z"})
    assert r.status_code == 200 and "basis" in r.json()["data"]


# ---------------------------------------------------------------- separation

def add_activity(minutes=120):
    db = session()
    end = utcnow() - timedelta(hours=3)
    db.add(ActivityEvent(
        event_id=str(uuid4()), source="browser", browser="firefox", domain="khanacademy.org",
        started_at=end - timedelta(minutes=minutes), ended_at=end, duration_seconds=minutes * 60,
        category="learning", classification_source="rule"))
    db.commit()


def test_activity_time_never_creates_or_changes_achievements(client):
    before_list = client.get(API).json()
    before_sum = summary(client, start_at="2020-01-01T00:00:00Z", end_at="2020-12-31T00:00:00Z")
    add_activity(600)
    add_activity(30)
    assert client.get(API).json() == before_list == {"data": [], "meta": {"limit": 50, "offset": 0, "total": 0}}
    s = summary(client, start_at=(utcnow() - timedelta(days=2)).isoformat(), end_at=utcnow().isoformat())
    assert s["total_achievements"] == 0 and all(c["quantities"] == [] and c["scores"] is None for c in s["by_category"])
    assert before_sum["total_achievements"] == 0


def test_achievement_totals_unchanged_by_activity_changes(client):
    make(client, achieved_at=(utcnow() - timedelta(hours=5)).isoformat(), quantity=10, unit="q")
    q = dict(start_at=(utcnow() - timedelta(days=1)).isoformat(), end_at=(utcnow() + timedelta(hours=1)).isoformat())
    first = summary(client, **q)
    add_activity(500)
    assert summary(client, **q) == first


def test_summary_exposes_no_mastery_or_progress_or_duration_fields(client):
    make(client, quantity=5, unit="q", score=1, score_max=2)
    s = summary(client, bucket="week")
    text = repr(s).lower()
    for banned in ("mastery", "mastered", "productiv", "duration", "progress", "percent", "minutes", "seconds"):
        assert banned not in text.replace("not proof of mastery", "").replace("activity time", "")
    assert set(s) == {"basis", "note", "period", "filters", "timezone", "bucket", "total_achievements", "by_category", "buckets"}


def test_achievement_endpoints_never_query_activity_tables(client, make_goal):
    statements: list[str] = []
    engine = session().get_bind()

    @event.listens_for(engine, "before_cursor_execute")
    def capture(conn, cursor, statement, parameters, context, executemany):  # noqa: ANN001
        statements.append(statement.lower())

    try:
        g = make_goal()
        a = make(client, goal_id=g["id"], quantity=1, unit="q")
        client.get(API)
        client.get(f"{API}/{a['id']}")
        client.patch(f"{API}/{a['id']}", json={"title": "x"})
        summary(client, bucket="day")
        client.delete(f"{API}/{a['id']}")
    finally:
        event.remove(engine, "before_cursor_execute", capture)
    assert statements and not any("activity_events" in s for s in statements)


def test_no_foreign_key_or_column_links_achievements_to_activity():
    cols = {c.name for c in Achievement.__table__.columns}
    assert not {"activity_id", "activity_event_id", "duration_seconds", "mastery"} & cols
    targets = {fk.column.table.name for fk in Achievement.__table__.foreign_keys}
    assert targets == {"goals"}


def test_achievements_do_not_touch_goals(client, make_goal):
    g = make_goal()
    before = client.get(f"/api/v1/goals/{g['id']}").json()
    a = make(client, goal_id=g["id"], score=10, score_max=10)
    client.patch(f"{API}/{a['id']}", json={"title": "again"})
    client.delete(f"{API}/{a['id']}")
    assert client.get(f"/api/v1/goals/{g['id']}").json() == before
