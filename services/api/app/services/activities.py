"""Activity business logic. Routes stay thin; all rules live here."""

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import distinct, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, DomainValidationError, NotFoundError
from app.models.activity import (
    ActivityCategory,
    ActivityEvent,
    ActivitySource,
    ClassificationSource,
)
from app.schemas.activity import (
    ActivityEventIn,
    ActivitySummary,
    CategoryTotal,
    DomainTotal,
    IngestResult,
    SummaryPeriod,
)
from app.services import domain_overrides


def _payload(event: ActivityEventIn | ActivityEvent) -> tuple:
    """Fields that define an event's identity for idempotency comparison.

    Classification is excluded on purpose: a user's manual correction must not
    make an identical retry look like a conflict.
    """
    return (event.browser, event.domain, event.started_at, event.ended_at)


def _validate_range(start_at: datetime | None, end_at: datetime | None) -> None:
    if start_at is not None and end_at is not None and end_at <= start_at:
        raise DomainValidationError(
            "The request is invalid.",
            [{"field": "end_at", "issue": "end_at must be after start_at."}],
        )


def _ingest_once(db: Session, events: list[ActivityEventIn]) -> IngestResult:
    # One query for every domain in the batch (no per-event lookups).
    overrides = domain_overrides.load_overrides(db, (e.domain for e in events))
    existing = {
        row.event_id: row
        for row in db.scalars(
            select(ActivityEvent).where(
                ActivityEvent.event_id.in_([str(e.event_id) for e in events])
            )
        )
    }

    conflicts: list[dict[str, str]] = []
    to_insert: dict[str, ActivityEvent] = {}
    duplicates = 0

    for index, event in enumerate(events):
        key = str(event.event_id)
        known = existing.get(key) or to_insert.get(key)
        if known is not None:
            if _payload(known) == _payload(event):
                duplicates += 1
            else:
                conflicts.append(
                    {
                        "field": f"events.{index}.event_id",
                        "issue": "Event ID already exists with a different payload.",
                    }
                )
            continue

        category, source = domain_overrides.classify_with_overrides(event.domain, overrides)
        to_insert[key] = ActivityEvent(
            event_id=key,
            source=ActivitySource.BROWSER.value,
            browser=event.browser,
            domain=event.domain,
            started_at=event.started_at,
            ended_at=event.ended_at,
            duration_seconds=int((event.ended_at - event.started_at).total_seconds()),
            category=category.value,
            classification_source=source.value,
        )

    if conflicts:
        raise ConflictError("The batch contains conflicting event IDs; nothing was stored.", conflicts)

    db.add_all(to_insert.values())
    db.flush()  # the first INSERT takes SQLite's write lock: no override can change from here on
    if to_insert:
        # Re-check under the lock. An override written between the lookup above and this point
        # (a user classifying a domain while the extension delivers) must not leave stale rows.
        current = domain_overrides.load_overrides(db, (row.domain for row in to_insert.values()))
        for row in to_insert.values():  # assigning an unchanged value emits no UPDATE
            category, source = domain_overrides.classify_with_overrides(row.domain, current)
            row.category = category.value
            row.classification_source = source.value
    db.commit()
    return IngestResult(received=len(events), accepted=len(to_insert), duplicates=duplicates)


def _is_event_id_unique_violation(exc: IntegrityError) -> bool:
    """True only for a unique violation on ``event_id`` (the concurrent-insert race).

    Any other integrity failure (CHECK, NOT NULL, ...) is a real error and must
    not be retried or reported as a successful retry.
    """
    message = str(exc.orig).lower()
    return "event_id" in message and ("unique" in message or "duplicate" in message)


def ingest_events(db: Session, events: list[ActivityEventIn]) -> IngestResult:
    """Store a validated batch atomically and idempotently.

    All-or-nothing: any conflict aborts the whole batch before anything is
    written. If a concurrent request inserted the same event_id between our
    lookup and commit (unique violation on event_id), the transaction is rolled
    back and retried once: the retry then sees the committed row and reports a
    duplicate (identical payload) or a 409 conflict (different payload).
    Other integrity errors propagate (500) and store nothing.
    """
    try:
        return _ingest_once(db, events)
    except IntegrityError as exc:
        db.rollback()
        if not _is_event_id_unique_violation(exc):
            raise
        return _ingest_once(db, events)


def _filtered(
    *,
    start_at: datetime | None,
    end_at: datetime | None,
    category: str | None,
    domain: str | None,
):
    conditions = []
    # Events are attributed to the period in which they STARTED (no clipping).
    if start_at is not None:
        conditions.append(ActivityEvent.started_at >= start_at)
    if end_at is not None:
        conditions.append(ActivityEvent.started_at < end_at)
    if category is not None:
        conditions.append(ActivityEvent.category == category)
    if domain is not None:
        conditions.append(ActivityEvent.domain == domain)
    return conditions


def list_activities(
    db: Session,
    *,
    start_at: datetime | None,
    end_at: datetime | None,
    category: str | None,
    domain: str | None,
    limit: int,
    offset: int,
) -> tuple[list[ActivityEvent], int]:
    _validate_range(start_at, end_at)
    conditions = _filtered(start_at=start_at, end_at=end_at, category=category, domain=domain)
    total = db.scalar(select(func.count()).select_from(ActivityEvent).where(*conditions)) or 0
    items = db.scalars(
        select(ActivityEvent)
        .where(*conditions)
        .order_by(ActivityEvent.started_at.desc(), ActivityEvent.id)
        .limit(limit)
        .offset(offset)
    ).all()
    return list(items), total


def summarize(
    db: Session, *, start_at: datetime, end_at: datetime, domain_limit: int
) -> ActivitySummary:
    _validate_range(start_at, end_at)
    where = _filtered(start_at=start_at, end_at=end_at, category=None, domain=None)
    duration = func.coalesce(func.sum(ActivityEvent.duration_seconds), 0)

    total_seconds, event_count, domain_count = db.execute(
        select(duration, func.count(), func.count(distinct(ActivityEvent.domain))).where(*where)
    ).one()

    by_category_rows = {
        row.category: row
        for row in db.execute(
            select(
                ActivityEvent.category,
                duration.label("seconds"),
                func.count().label("n"),
            )
            .where(*where)
            .group_by(ActivityEvent.category)
        )
    }
    by_category = [
        CategoryTotal(
            category=cat,
            duration_seconds=int(by_category_rows[cat.value].seconds) if cat.value in by_category_rows else 0,
            event_count=int(by_category_rows[cat.value].n) if cat.value in by_category_rows else 0,
        )
        for cat in ActivityCategory
    ]

    by_domain = [
        DomainTotal(domain=row.domain, duration_seconds=int(row.seconds), event_count=int(row.n))
        for row in db.execute(
            select(ActivityEvent.domain, duration.label("seconds"), func.count().label("n"))
            .where(*where)
            .group_by(ActivityEvent.domain)
            .order_by(duration.desc(), ActivityEvent.domain)
            .limit(domain_limit)
        )
    ]

    return ActivitySummary(
        period=SummaryPeriod(
            start_at=start_at.astimezone(timezone.utc), end_at=end_at.astimezone(timezone.utc)
        ),
        total_observed_duration_seconds=int(total_seconds),
        event_count=int(event_count),
        by_category=by_category,
        by_domain=by_domain,
        domain_count=int(domain_count),
    )


def update_classification(db: Session, activity_id: UUID, category: str) -> ActivityEvent:
    """Manual classification of an activity = a persistent classification of its DOMAIN.

    Creates or updates the domain override (re-classifying the domain's rows, see
    ``domain_overrides``). The addressed event itself is always set to the chosen category with
    source ``override``, even if it carried a legacy per-event ``user`` decision: acting on it
    is an explicit, newer decision.
    """
    activity = db.get(ActivityEvent, str(activity_id))
    if activity is None:
        raise NotFoundError("Activity not found.")
    domain_overrides.apply_override(db, activity.domain, category)
    activity.category = category
    activity.classification_source = ClassificationSource.OVERRIDE.value
    db.commit()
    db.refresh(activity)
    return activity
