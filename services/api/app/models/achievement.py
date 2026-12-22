"""Manual achievement model (docs/DATABASE.md: achievements).

Achievements are user-entered outcomes. There is intentionally no column or
relationship linking them to activity events or to knowledge assessments:
activity duration, achievement evidence and mastery stay separate.
"""

from datetime import datetime
from uuid import uuid4

from sqlalchemy import CheckConstraint, Float, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base
from app.db.types import UTCDateTime, utcnow
from app.models.goal import GoalCategory


def _in_list(column: str, enum: type) -> str:
    return f"{column} IN ({', '.join(repr(m.value) for m in enum)})"


class Achievement(Base):
    # No CHECK below depends on the current time; time rules are application-level.
    __tablename__ = "achievements"
    __table_args__ = (
        CheckConstraint(_in_list("category", GoalCategory), name="category_valid"),
        CheckConstraint("length(title) BETWEEN 1 AND 120", name="title_length"),
        CheckConstraint("quantity IS NULL OR quantity > 0", name="quantity_positive"),
        CheckConstraint("unit IS NULL OR length(unit) BETWEEN 1 AND 30", name="unit_length"),
        CheckConstraint("(quantity IS NULL) = (unit IS NULL)", name="quantity_unit_pair"),
        CheckConstraint("score IS NULL OR score >= 0", name="score_nonneg"),
        CheckConstraint("score_max IS NULL OR score_max > 0", name="score_max_positive"),
        CheckConstraint("(score IS NULL) = (score_max IS NULL)", name="score_pair"),
        CheckConstraint("score IS NULL OR score <= score_max", name="score_within_max"),
        Index("ix_achievements_achieved_at", "achieved_at"),
        Index("ix_achievements_category_achieved_at", "category", "achieved_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    # SET NULL: removing a goal must never erase achievement evidence (DATABASE.md section 7).
    goal_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("goals.id", ondelete="SET NULL"), nullable=True, index=True
    )
    category: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    quantity: Mapped[float | None] = mapped_column(Float, nullable=True)
    unit: Mapped[str | None] = mapped_column(String(30), nullable=True)
    score: Mapped[float | None] = mapped_column(Float, nullable=True)
    score_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    achieved_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow
    )
