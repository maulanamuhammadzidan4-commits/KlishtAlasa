"""Shared context assembly for chat and recommendation generation."""

from dataclasses import dataclass, field
from uuid import UUID

from sqlalchemy.orm import Session

from app.ai.prompts import render_context
from app.core.errors import ApiError, DomainValidationError
from app.models.source import SourceDocument, SourceStatus
from app.services import ai_context, retrieval


class SourceNotReadyError(ApiError):
    status_code = 409
    code = "SOURCE_NOT_READY"


@dataclass
class ContextBundle:
    text: str
    goal_ids: list[str] = field(default_factory=list)
    activity_days: int | None = None
    hits: list[retrieval.Hit] = field(default_factory=list)
    labels: dict[str, retrieval.Hit] = field(default_factory=dict)

    @property
    def goal_count(self) -> int:
        return len(self.goal_ids)


def validate_sources(db: Session, source_ids: list[UUID]) -> list[str]:
    """Every explicitly selected source must exist and be ready."""
    ids = [str(i) for i in source_ids]
    missing: list[dict[str, str]] = []
    not_ready: list[dict[str, str]] = []
    for sid in ids:
        source = db.get(SourceDocument, sid)
        if source is None:
            missing.append({"field": "source_ids", "issue": f"Source {sid} does not exist."})
        elif source.status != SourceStatus.READY.value:
            not_ready.append(
                {"field": "source_ids", "issue": f"Source {sid} is not ready (status: {source.status})."}
            )
    if missing:
        raise DomainValidationError("The request is invalid.", missing)
    if not_ready:
        raise SourceNotReadyError("A selected source is not ready to be used.", not_ready)
    return ids


def build_context(
    db: Session,
    *,
    query: str,
    source_ids: list[str],
    include_goals: bool,
    activity_days: int | None,
    activity_domain_limit: int,
    query_with_goal_titles: bool = False,
) -> ContextBundle:
    goals: list[dict] | None = None
    goal_ids: list[str] = []
    if include_goals:
        goals, goal_ids = ai_context.goal_context(db)
    activity = None
    if activity_days is not None:
        activity = ai_context.activity_context(db, days=activity_days, domain_limit=activity_domain_limit)
    if query_with_goal_titles and goals:
        # Vague requests ("recommend something") still find excerpts on the user's goals.
        query = query + " " + " ".join(g["title"] for g in goals)
    hits = retrieval.search(db, query, source_ids) if source_ids else []
    labels = {f"S{i}": hit for i, hit in enumerate(hits, start=1)}
    text = render_context(
        goals=goals,
        activity=activity,
        excerpts=[(lab, h.source_title, h.locator, h.text) for lab, h in labels.items()],
        sources_requested=bool(source_ids),
    )
    return ContextBundle(
        text=text, goal_ids=goal_ids, activity_days=activity_days, hits=hits, labels=labels
    )
