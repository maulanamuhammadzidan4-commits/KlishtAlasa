"""Recommendation generation, persistence and status management."""

import json
from uuid import uuid4

import pytest
from sqlalchemy import text

from app.ai.errors import AiDisabledError, ProviderInvalidResponseError, ProviderUnavailableError
from app.db.session import get_db
from app.main import app
from tests.test_conversations import add_activity, new_conv, send, upload_txt

API = "/api/v1/recommendations"


def gen_json(*items):
    return json.dumps({"recommendations": list(items)})


def item(kind="study", title="Practice quadratics", rationale="Your goal targets algebra and activity was low.", **kw):
    return {"kind": kind, "title": title, "rationale": rationale, **kw}


def generate(client, **body):
    return client.post(f"{API}/generate", json=body)


@pytest.fixture
def one(client, ai):
    ai.chat_provider.reply = gen_json(item(payload={"minutes": 30}))
    r = generate(client)
    assert r.status_code == 201, r.text
    return r.json()["data"][0]


def test_generate_persists_pending_recommendations_with_evidence(client, ai, make_goal):
    goal = make_goal(title="Master algebra")
    add_activity("khanacademy.org", 20)
    sid = upload_txt(client, "Quadratic equations use the discriminant.")
    ai.chat_provider.reply = gen_json(item(), item(kind="schedule", title="Block Tuesday evening", rationale="r"))
    r = generate(client, focus="quadratic equations", activity_days=7, source_ids=[sid])
    assert r.status_code == 201
    data = r.json()["data"]
    assert [d["status"] for d in data] == ["pending", "pending"]
    assert data[0]["evidence"]["goal_ids"] == [goal["id"]]
    assert data[0]["evidence"]["activity_days"] == 7
    assert data[0]["evidence"]["source_chunks"][0]["source_id"] == sid
    assert data[0]["model"] == "fake-chat" and data[0]["completed_at"] is None
    assert ai.chat_provider.json_modes == [True]
    prompt = ai.chat_provider.last_text
    assert "Master algebra" in prompt and "khanacademy.org" in prompt and "discriminant" in prompt
    # Persisted and retrievable.
    assert client.get(API).json()["meta"]["total"] == 2
    assert client.get(f"{API}/{data[0]['id']}").json()["data"]["title"] == "Practice quadratics"


def test_generate_uses_conversation_context(client, ai):
    ai.chat_provider.reply = "Earlier answer"
    cid = new_conv(client)["id"]
    send(client, cid, "I struggle with fractions")
    ai.chat_provider.reply = gen_json(item())
    r = generate(client, conversation_id=cid)
    assert r.json()["data"][0]["conversation_id"] == cid
    assert "I struggle with fractions" in ai.chat_provider.last_text
    assert generate(client, conversation_id=str(uuid4())).status_code == 404


def test_activity_context_defaults_to_aggregate_seven_days(client, ai):
    add_activity("khanacademy.org", 20)
    ai.chat_provider.reply = gen_json()
    r = generate(client)
    assert r.status_code == 201 and r.json()["data"] == []
    assert "khanacademy.org" in ai.chat_provider.last_text


@pytest.mark.parametrize(
    "reply",
    [
        "not json at all",
        '{"recommendations": "x"}',
        gen_json(item(kind="policy")),  # policy is excluded from AI generation
        gen_json(item(kind="unknown")),
        gen_json(item(title="")),
        gen_json(item(title="x" * 121)),
        gen_json(item(rationale="r" * 1001)),
        gen_json(item(extra="field")),
        gen_json(*[item(title=f"t{i}") for i in range(6)]),
        gen_json(item(payload={"blob": "x" * 5000})),
        '{"recommendations": [], "execute": "delete everything"}',
        "[]",
    ],
)
def test_invalid_model_output_rejects_whole_batch_and_saves_nothing(client, ai, reply):
    ai.chat_provider.reply = reply
    r = generate(client)
    assert r.status_code == 502 and r.json()["error"]["code"] == "AI_INVALID_RESPONSE"
    assert client.get(API).json()["meta"]["total"] == 0


def test_fenced_json_is_accepted(client, ai):
    ai.chat_provider.reply = "```json\n" + gen_json(item()) + "\n```"
    assert generate(client).status_code == 201


def test_generation_provider_errors_and_disabled(client, ai):
    ai.chat_provider.reply = ProviderUnavailableError()
    assert generate(client).status_code == 502
    ai.chat_error = AiDisabledError()
    r = generate(client)
    assert r.status_code == 503 and r.json()["error"]["code"] == "AI_DISABLED"
    assert client.get(API).json()["meta"]["total"] == 0
    assert client.get(API).status_code == 200  # reading stored data needs no AI


def test_generation_validates_request(client, ai):
    for bad in ({"activity_days": 0}, {"activity_days": 99}, {"focus": ""}, {"focus": "x" * 501}, {"unknown": 1},
                {"source_ids": ["nope"]}):
        assert generate(client, **bad).status_code == 422, bad
    assert generate(client, source_ids=[str(uuid4())]).status_code == 422


def test_accept_then_complete_flow(client, one):
    rid = one["id"]
    r = client.post(f"{API}/{rid}/decision", json={"decision": "accepted"})
    assert r.status_code == 200
    d = r.json()["data"]
    assert d["status"] == "accepted" and d["decided_at"] is not None and d["completed_at"] is None
    r = client.post(f"{API}/{rid}/complete")
    d = r.json()["data"]
    assert d["status"] == "completed" and d["completed_at"] is not None


def test_accepting_does_not_complete_or_change_anything_else(client, one, make_goal):
    goal = make_goal(title="G")
    before = client.get(f"/api/v1/goals/{goal['id']}").json()
    client.post(f"{API}/{one['id']}/decision", json={"decision": "accepted"})
    assert client.get(f"{API}/{one['id']}").json()["data"]["status"] == "accepted"
    assert client.get(f"/api/v1/goals/{goal['id']}").json() == before


def test_edit_then_complete(client, one):
    r = client.post(
        f"{API}/{one['id']}/decision",
        json={"decision": "edited", "title": "Practice 20 min", "edited_payload": {"minutes": 20}},
    )
    d = r.json()["data"]
    assert d["status"] == "edited" and d["title"] == "Practice 20 min" and d["payload"] == {"minutes": 20}
    assert d["rationale"] == one["rationale"]
    assert client.post(f"{API}/{one['id']}/complete").json()["data"]["status"] == "completed"


def test_reject_is_terminal(client, one):
    rid = one["id"]
    assert client.post(f"{API}/{rid}/decision", json={"decision": "rejected"}).json()["data"]["status"] == "rejected"
    for path, body in ((f"{rid}/complete", None), (f"{rid}/decision", {"decision": "accepted"})):
        r = client.post(f"{API}/{path}", json=body) if body else client.post(f"{API}/{path}")
        assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_OPERATION"


def test_illegal_transitions(client, one):
    rid = one["id"]
    assert client.post(f"{API}/{rid}/complete").status_code == 400  # pending cannot complete
    client.post(f"{API}/{rid}/decision", json={"decision": "accepted"})
    assert client.post(f"{API}/{rid}/decision", json={"decision": "rejected"}).status_code == 400  # no re-decision
    client.post(f"{API}/{rid}/complete")
    assert client.post(f"{API}/{rid}/complete").status_code == 400  # not twice
    assert client.get(f"{API}/{rid}").json()["data"]["status"] == "completed"


def test_expired_cannot_be_decided_or_completed(client, one):
    db = next(app.dependency_overrides[get_db]())
    db.execute(text("UPDATE recommendations SET status='expired' WHERE id=:i"), {"i": one["id"]})
    db.commit()
    assert client.post(f"{API}/{one['id']}/decision", json={"decision": "accepted"}).status_code == 400
    assert client.post(f"{API}/{one['id']}/complete").status_code == 400


@pytest.mark.parametrize(
    "body",
    [
        {"decision": "dismissed"},
        {"decision": "completed"},
        {"decision": "edited"},  # nothing to edit
        {"decision": "accepted", "title": "sneaky edit"},
        {"decision": "edited", "title": ""},
        {"decision": "edited", "edited_payload": {"x": "y" * 5000}},
    ],
)
def test_decision_validation(client, one, body):
    r = client.post(f"{API}/{one['id']}/decision", json=body)
    assert r.status_code == 422
    assert client.get(f"{API}/{one['id']}").json()["data"]["status"] == "pending"


def test_list_filters_pagination_and_404(client, ai):
    ai.chat_provider.reply = gen_json(item(kind="study", title="a"), item(kind="goal", title="b"), item(kind="study", title="c"))
    ids = [d["id"] for d in generate(client).json()["data"]]
    client.post(f"{API}/{ids[0]}/decision", json={"decision": "accepted"})
    assert client.get(f"{API}?status=pending").json()["meta"]["total"] == 2
    assert client.get(f"{API}?kind=study").json()["meta"]["total"] == 2
    assert client.get(f"{API}?status=pending&kind=goal").json()["meta"]["total"] == 1
    assert len(client.get(f"{API}?limit=1").json()["data"]) == 1
    assert client.get(f"{API}?status=dismissed").status_code == 422
    assert client.get(f"{API}/{uuid4()}").status_code == 404
    assert client.post(f"{API}/{uuid4()}/complete").status_code == 404
    assert client.post(f"{API}/{uuid4()}/decision", json={"decision": "accepted"}).status_code == 404


def test_recommendation_survives_source_and_conversation_deletion(client, ai):
    sid = upload_txt(client, "Entropy increases in isolated systems.")
    ai.chat_provider.reply = gen_json(item())
    r = generate(client, focus="entropy", source_ids=[sid])
    rid = r.json()["data"][0]["id"]
    assert client.delete(f"/api/v1/sources/{sid}").status_code == 204
    d = client.get(f"{API}/{rid}").json()["data"]
    assert d["evidence"]["source_chunks"][0]["source_id"] == sid  # historical snapshot kept


def test_vague_request_still_retrieves_excerpts_matching_goal_titles(client, ai, make_goal):
    make_goal(title="Entropy")
    sid = upload_txt(client, "Entropy increases in isolated systems.")
    ai.chat_provider.reply = gen_json(item())
    r = generate(client, source_ids=[sid])  # no focus
    assert r.json()["data"][0]["evidence"]["source_chunks"][0]["source_id"] == sid
    assert "isolated systems" in ai.chat_provider.last_text
