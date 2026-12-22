"""Manual achievement CRUD and summaries.

This module never reads activity events or knowledge data. Summaries describe
only what the user recorded.
"""

import math
from datetime import UTC, date, datetime, timedelta, timezone
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo, available_timezones

from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import DomainValidationError, NotFoundError
from app.models.achievement import Achievement
from app.models.goal import Goal, GoalCategory, GoalStatus
from app.schemas.achievement import (
    AchievementCreate,
    AchievementSummary,
    AchievementUpdate,
    BucketCount,
    CategorySummary,
    QuantityTotal,
    ScoreTotals,
    SummaryFilters,
    SummaryPeriod,
)

MAX_SUMMARY_DAYS = 366
ROUND_DIGITS = 6
SUMMARY_NOTE = (
    "Counts and totals come only from manually recorded achievements. "
    "They are not derived from activity time and are not proof of mastery."
)
CATEGORY_ORDER = [c.value for c in GoalCategory]  # mathematics, english, japanese, academic, discipline

_PATCH_FIELDS = (
    "category", "title", "achieved_at", "description", "goal_id", "quantity", "unit", "score", "score_max",
)


def get_achievement(db: Session, achievement_id: UUID | str) -> Achievement:
    row = db.get(Achievement, str(achievement_id))
    if row is None:
        raise NotFoundError("Achievement not found.")
    return row


def _validate_goal(db: Session, goal_id: UUID | str | None) -> None:
    if goal_id is None:
        return
    goal = db.get(Goal, str(goal_id))
    if goal is None:
        raise DomainValidationError(
            "The request is invalid.", [{"field": "goal_id", "issue": "Goal does not exist."}]
        )
    if goal.status == GoalStatus.ARCHIVED.value:
        raise DomainValidationError(
            "The request is invalid.", [{"field": "goal_id", "issue": "Goal is archived."}]
        )


def _check_range(start_at: datetime | None, end_at: datetime | None) -> None:
    if start_at is not None and end_at is not None and end_at <= start_at:
        raise DomainValidationError(
            "The request is invalid.", [{"field": "end_at", "issue": "end_at must be after start_at."}]
        )


def _filters(
    *, category: str | None, goal_id: UUID | None, start_at: datetime | None, end_at: datetime | None
) -> list:
    conditions = []
    if category is not None:
        conditions.append(Achievement.category == category)
    if goal_id is not None:
        conditions.append(Achievement.goal_id == str(goal_id))
    if start_at is not None:
        conditions.append(Achievement.achieved_at >= start_at)
    if end_at is not None:
        conditions.append(Achievement.achieved_at < end_at)
    return conditions


def list_achievements(
    db: Session,
    *,
    category: str | None,
    goal_id: UUID | None,
    start_at: datetime | None,
    end_at: datetime | None,
    limit: int,
    offset: int,
) -> tuple[list[Achievement], int]:
    _check_range(start_at, end_at)
    where = _filters(category=category, goal_id=goal_id, start_at=start_at, end_at=end_at)
    total = db.scalar(select(func.count()).select_from(Achievement).where(*where)) or 0
    items = db.scalars(
        select(Achievement)
        .where(*where)
        .order_by(Achievement.achieved_at.desc(), Achievement.id)
        .limit(limit)
        .offset(offset)
    ).all()
    return list(items), total


def create_achievement(db: Session, data: AchievementCreate) -> Achievement:
    _validate_goal(db, data.goal_id)
    row = Achievement(
        id=str(uuid4()),
        goal_id=str(data.goal_id) if data.goal_id else None,
        category=data.category,
        title=data.title,
        description=data.description,
        quantity=data.quantity,
        unit=data.unit,
        score=data.score,
        score_max=data.score_max,
        achieved_at=data.achieved_at,
    )
    try:
        db.add(row)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(row)
    return row


def _details_from(exc: ValidationError) -> list[dict[str, str]]:
    details = []
    for err in exc.errors():
        field = ".".join(str(p) for p in err["loc"]) or "body"
        details.append({"field": field, "issue": str(err["msg"]).removeprefix("Value error, ")})
    return details


def update_achievement(db: Session, achievement_id: UUID, data: AchievementUpdate) -> Achievement:
    row = get_achievement(db, achievement_id)
    changes = data.model_dump(exclude_unset=True)

    # Validate the MERGED record against every create rule. The time rules are
    # re-checked only when achieved_at is actually being changed.
    merged = {name: getattr(row, name) for name in _PATCH_FIELDS}
    merged.update(changes)
    try:
        validated = AchievementCreate.model_validate(
            merged, context={"check_time": "achieved_at" in changes}
        )
    except ValidationError as exc:
        raise DomainValidationError("The request is invalid.", _details_from(exc)) from None

    if "goal_id" in changes and changes["goal_id"] is not None:
        _validate_goal(db, changes["goal_id"])

    values = validated.model_dump()
    values["goal_id"] = str(validated.goal_id) if validated.goal_id else None
    for name in _PATCH_FIELDS:
        if name in changes:
            setattr(row, name, values[name])
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(row)
    return row


def delete_achievement(db: Session, achievement_id: UUID) -> None:
    row = get_achievement(db, achievement_id)
    db.delete(row)
    db.commit()


# ---------------------------------------------------------------- summary


def _resolve_timezone(name: str):
    if name == "UTC":
        return timezone.utc
    if name in available_timezones():
        return ZoneInfo(name)
    raise DomainValidationError(
        "The request is invalid.", [{"field": "timezone", "issue": "Unknown IANA timezone."}]
    )


def _bucket_start(day: date, bucket: str) -> date:
    if bucket == "week":
        return day - timedelta(days=day.weekday())
    if bucket == "month":
        return day.replace(day=1)
    return day


def _next_bucket(day: date, bucket: str) -> date:
    if bucket == "day":
        return day + timedelta(days=1)
    if bucket == "week":
        return day + timedelta(days=7)
    return date(day.year + (day.month == 12), day.month % 12 + 1, 1)


def _r(value: float) -> float:
    return round(value, ROUND_DIGITS)


def summarize(
    db: Session,
    *,
    start_at: datetime,
    end_at: datetime,
    category: str | None,
    goal_id: UUID | None,
    bucket: str,
    timezone_name: str,
) -> AchievementSummary:
    _check_range(start_at, end_at)
    if end_at - start_at > timedelta(days=MAX_SUMMARY_DAYS):
        raise DomainValidationError(
            "The request is invalid.",
            [{"field": "end_at", "issue": f"The period must not exceed {MAX_SUMMARY_DAYS} days."}],
        )
    tz = _resolve_timezone(timezone_name)

    where = _filters(category=category, goal_id=goal_id, start_at=start_at, end_at=end_at)
    rows = db.execute(
        select(
            Achievement.category,
            Achievement.quantity,
            Achievement.unit,
            Achievement.score,
            Achievement.score_max,
            Achievement.achieved_at,
        ).where(*where)
    ).all()

    categories = [category] if category else CATEGORY_ORDER
    counts = {c: 0 for c in categories}
    quantities: dict[str, dict[str, list[float]]] = {c: {} for c in categories}
    scores: dict[str, list[tuple[float, float]]] = {c: [] for c in categories}
    bucket_counts: dict[date, int] = {}

    for row in rows:
        counts[row.category] += 1
        if row.quantity is not None:
            quantities[row.category].setdefault(row.unit, []).append(row.quantity)
        if row.score is not None:
            scores[row.category].append((row.score, row.score_max))
        if bucket != "none":
            key = _bucket_start(row.achieved_at.astimezone(tz).date(), bucket)
            bucket_counts[key] = bucket_counts.get(key, 0) + 1

    by_category: list[CategorySummary] = []
    for c in categories:
        score_pairs = scores[c]
        score_totals = None
        if score_pairs:
            total_score = math.fsum(s for s, _ in score_pairs)
            total_max = math.fsum(m for _, m in score_pairs)
            score_totals = ScoreTotals(
                entries=len(score_pairs),
                total_score=_r(total_score),
                total_score_max=_r(total_max),
                score_ratio=round(total_score / total_max, 4),
            )
        by_category.append(
            CategorySummary(
                category=c,
                achievements=counts[c],
                quantities=[
                    QuantityTotal(unit=u, total=_r(math.fsum(v)), entries=len(v))
                    for u, v in sorted(quantities[c].items())
                ],
                scores=score_totals,
            )
        )

    buckets = None
    if bucket != "none":
        first = _bucket_start(start_at.astimezone(tz).date(), bucket)
        last_day = (end_at - timedelta(microseconds=1)).astimezone(tz).date()
        last = _bucket_start(last_day, bucket)
        buckets = []
        cursor = first
        while cursor <= last:
            buckets.append(BucketCount(start_date=cursor.isoformat(), achievements=bucket_counts.get(cursor, 0)))
            cursor = _next_bucket(cursor, bucket)

    return AchievementSummary(
        note=SUMMARY_NOTE,
        period=SummaryPeriod(start_at=start_at.astimezone(UTC), end_at=end_at.astimezone(UTC)),
        filters=SummaryFilters(category=category, goal_id=goal_id),
        timezone=timezone_name,
        bucket=bucket,
        total_achievements=sum(counts.values()),
        by_category=by_category,
        buckets=buckets,
    )
