"""Aggregated Goal and Activity context for the AI. Read-only; minimal by design."""

from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.types import utcnow
from app.models.goal import Goal, GoalStatus
from app.services import activities

MAX_GOALS = 20
GOAL_DESCRIPTION_CHARS = 300


def goal_context(db: Session) -> tuple[list[dict], list[str]]:
    """Active goals only, bounded. The Goal model has no progress field, so none is sent."""
    rows = db.scalars(
        select(Goal)
        .where(Goal.status == GoalStatus.ACTIVE.value)
        .order_by(Goal.priority, Goal.target_date.is_(None), Goal.target_date, Goal.created_at, Goal.id)
        .limit(MAX_GOALS)
    ).all()
    items = [
        {
            "title": g.title,
            "description": (g.description or "")[:GOAL_DESCRIPTION_CHARS] or None,
            "category": g.category,
            "priority": g.priority,
            "status": g.status,
            "target_date": g.target_date.isoformat() if g.target_date else None,
        }
        for g in rows
    ]
    return items, [g.id for g in rows]


def activity_context(db: Session, *, days: int, domain_limit: int) -> dict:
    """Existing aggregate summary only: category totals and top bare domains.

    No raw events, URLs, titles or page content ever leave the database here.
    """
    end = utcnow()
    summary = activities.summarize(
        db, start_at=end - timedelta(days=days), end_at=end, domain_limit=domain_limit
    )
    return {
        "note": "Observed browser foreground time. Not proof of attention, productivity or learning.",
        "period_days": days,
        "period_start": summary.period.start_at.isoformat(),
        "period_end": summary.period.end_at.isoformat(),
        "total_observed_minutes": round(summary.total_observed_duration_seconds / 60),
        "minutes_by_category": {
            c.category.value: round(c.duration_seconds / 60) for c in summary.by_category if c.duration_seconds
        },
        "top_domains_minutes": {d.domain: round(d.duration_seconds / 60) for d in summary.by_domain},
    }
