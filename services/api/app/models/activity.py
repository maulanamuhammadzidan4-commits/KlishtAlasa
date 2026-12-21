"""ActivityEvent ORM model (docs/DATABASE.md: activity_events).

Privacy: only metadata needed for time accounting is stored. There is
deliberately no column for URL, query string, page title or page content.
"""

from datetime import datetime
from enum import StrEnum
from uuid import uuid4

from sqlalchemy import CheckConstraint, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base
from app.db.types import UTCDateTime, utcnow


class ActivityCategory(StrEnum):
    LEARNING = "learning"
    RESEARCH = "research"
    ENTERTAINMENT = "entertainment"
    COMMUNICATION = "communication"
    OTHER = "other"
    UNCLASSIFIED = "unclassified"


class ClassificationSource(StrEnum):
    RULE = "rule"
    # Legacy: a manual correction of ONE event made before domain overrides existed. Kept untouched
    # by override changes (an explicit per-event decision); no new rows get this value.
    USER = "user"
    UNKNOWN = "unknown"
    # Classified by a persistent domain override (a manual decision, applied to the whole domain).
    OVERRIDE = "override"


class ActivitySource(StrEnum):
    BROWSER = "browser"


def _in_list(column: str, enum: type[StrEnum]) -> str:
    return f"{column} IN ({', '.join(repr(m.value) for m in enum)})"


class ActivityEvent(Base):
    __tablename__ = "activity_events"
    __table_args__ = (
        CheckConstraint(_in_list("source", ActivitySource), name="source_valid"),
        CheckConstraint(_in_list("category", ActivityCategory), name="category_valid"),
        CheckConstraint(
            _in_list("classification_source", ClassificationSource),
            name="classification_source_valid",
        ),
        CheckConstraint("duration_seconds >= 0", name="duration_non_negative"),
        CheckConstraint("ended_at > started_at", name="interval_ordered"),
        CheckConstraint("length(domain) BETWEEN 1 AND 253", name="domain_length"),
        Index("ix_activity_events_started_at", "started_at"),
        Index("ix_activity_events_domain_started_at", "domain", "started_at"),
        Index("ix_activity_events_category_started_at", "category", "started_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    # Client-generated idempotency key (canonical lowercase UUID string).
    event_id: Mapped[str] = mapped_column(String(36), nullable=False, unique=True, index=True)
    source: Mapped[str] = mapped_column(
        String(20), nullable=False, default=ActivitySource.BROWSER.value
    )
    browser: Mapped[str] = mapped_column(String(32), nullable=False)
    domain: Mapped[str] = mapped_column(String(253), nullable=False)
    started_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    ended_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    category: Mapped[str] = mapped_column(String(20), nullable=False)
    classification_source: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
