"""Recommendation generation, persistence and user-controlled status changes.

No path in this module changes goals, policies, restrictions or activity
classification. Status changes only update the recommendation record.
"""

import json
import re
from uuid import UUID

from pydantic import ValidationError
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.ai.base import ChatMessage
from app.ai.errors import ProviderInvalidResponseError
from app.ai.factory import ProviderFactory
from app.ai.prompts import SYSTEM_PROMPT
from app.core.errors import InvalidOperationError, NotFoundError
from app.db.types import utcnow
from app.models.recommendation import Recommendation, RecommendationStatus
from app.schemas.recommendation import DecisionRequest, GeneratedBatch, GenerateRequest
from app.services import chat_context, conversations

GENERATION_INSTRUCTIONS = """Task: propose at most 5 concrete, actionable study recommendations for the user.
Base them ONLY on the goals, activity summary and document excerpts in the context, and on the conversation so far.
Each rationale must explain the reasoning and say which goal, activity pattern or excerpt label (e.g. S1) it rests on.
Do not treat foreground time as proof of attention or learning. If the context is too thin, return fewer items or an empty list.
Respond with JSON only, no prose and no markdown, exactly in this shape:
{"recommendations": [{"kind": "goal|schedule|study|general", "title": "<=120 chars", "rationale": "<=1000 chars", "payload": null}]}
Allowed kinds: goal, schedule, study, general. Never use kind "policy". payload is optional free-form JSON (max 4000 chars) and is only displayed, never executed."""

_FENCE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)

# status -> statuses it may move to (user-driven only; `expired` is not automated in the MVP)
_DECISION_FROM = {RecommendationStatus.PENDING.value}
_COMPLETE_FROM = {RecommendationStatus.ACCEPTED.value, RecommendationStatus.EDITED.value}


def parse_generation(text: str) -> GeneratedBatch:
    """Validate model output strictly; anything off rejects the whole batch."""
    try:
        return GeneratedBatch.model_validate(json.loads(_FENCE.sub("", text.strip())))
    except (ValueError, ValidationError):
        raise ProviderInvalidResponseError() from None


def get_recommendation(db: Session, recommendation_id: UUID | str) -> Recommendation:
    rec = db.get(Recommendation, str(recommendation_id))
    if rec is None:
        raise NotFoundError("Recommendation not found.")
    return rec


def list_recommendations(
    db: Session, *, status: str | None, kind: str | None, limit: int, offset: int
) -> tuple[list[Recommendation], int]:
    where = []
    if status:
        where.append(Recommendation.status == status)
    if kind:
        where.append(Recommendation.kind == kind)
    total = db.scalar(select(func.count()).select_from(Recommendation).where(*where)) or 0
    items = db.scalars(
        select(Recommendation)
        .where(*where)
        .order_by(Recommendation.created_at.desc(), Recommendation.id)
        .limit(limit)
        .offset(offset)
    ).all()
    return list(items), total


def generate(db: Session, providers: ProviderFactory, body: GenerateRequest) -> list[Recommendation]:
    conv_id: str | None = None
    history: list[ChatMessage] = []
    if body.conversation_id is not None:
        conv = conversations.get_conversation(db, body.conversation_id)
        conv_id = conv.id
        history = conversations.recent_history(db, conv.id)[-6:]
    provider = providers.chat()
    source_ids = chat_context.validate_sources(db, body.source_ids)

    focus = body.focus or "Give me recommendations for the coming week."
    ctx = chat_context.build_context(
        db,
        query=focus,
        source_ids=source_ids,
        include_goals=body.include_goals,
        activity_days=body.activity_days,
        activity_domain_limit=body.activity_domain_limit,
        query_with_goal_titles=True,
    )
    messages = [
        ChatMessage("system", SYSTEM_PROMPT),
        ChatMessage("system", GENERATION_INSTRUCTIONS),
        ChatMessage("system", "Context supplied by the app for this turn:\n\n" + ctx.text),
        *history,
        ChatMessage("user", focus),
    ]
    result = provider.complete(messages, json_mode=True)
    batch = parse_generation(result.text)

    evidence = {
        "goal_ids": ctx.goal_ids,
        "activity_days": ctx.activity_days,
        "source_chunks": [
            {"label": label, "source_id": h.source_id, "chunk_id": h.chunk_id, "locator": h.locator}
            for label, h in ctx.labels.items()
        ],
    }
    rows = [
        Recommendation(
            kind=item.kind,
            title=item.title,
            rationale=item.rationale,
            payload=item.payload,
            status=RecommendationStatus.PENDING.value,
            evidence=evidence,
            conversation_id=conv_id,
            model=result.model,
        )
        for item in batch.recommendations
    ]
    try:
        db.add_all(rows)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return rows


def decide(db: Session, recommendation_id: UUID, body: DecisionRequest) -> Recommendation:
    rec = get_recommendation(db, recommendation_id)
    now = utcnow()
    values: dict = {"status": body.decision, "decided_at": now, "updated_at": now}
    if body.decision == "edited":
        if body.title is not None:
            values["title"] = body.title
        if body.rationale is not None:
            values["rationale"] = body.rationale
        if body.edited_payload is not None:
            values["payload"] = body.edited_payload
    # Guarded transition: only a still-pending row can be decided (no double decisions).
    result = db.execute(
        update(Recommendation)
        .where(Recommendation.id == rec.id, Recommendation.status.in_(_DECISION_FROM))
        .values(**values)
    )
    db.commit()
    db.refresh(rec)
    if result.rowcount == 0:
        raise InvalidOperationError(f"Only pending recommendations can be decided (current status: {rec.status}).")
    return rec


def complete(db: Session, recommendation_id: UUID) -> Recommendation:
    rec = get_recommendation(db, recommendation_id)
    now = utcnow()
    result = db.execute(
        update(Recommendation)
        .where(Recommendation.id == rec.id, Recommendation.status.in_(_COMPLETE_FROM))
        .values(status=RecommendationStatus.COMPLETED.value, completed_at=now, updated_at=now)
    )
    db.commit()
    db.refresh(rec)
    if result.rowcount == 0:
        raise InvalidOperationError(
            f"Only accepted or edited recommendations can be completed (current status: {rec.status})."
        )
    return rec
