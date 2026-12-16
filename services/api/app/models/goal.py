"""Goal ORM model (docs/DATABASE.md: goals)."""

from datetime import date, datetime
from enum import StrEnum
from uuid import uuid4

from sqlalchemy import CheckConstraint, Date, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base
from app.db.types import UTCDateTime, utcnow


class GoalCategory(StrEnum):
    MATHEMATICS = "mathematics"
    ENGLISH = "english"
    JAPANESE = "japanese"
    ACADEMIC = "academic"
    DISCIPLINE = "discipline"


class GoalStatus(StrEnum):
    ACTIVE = "active"
    COMPLETED = "completed"
    ARCHIVED = "archived"


def _in_list(column: str, enum: type[StrEnum]) -> str:
    return f"{column} IN ({', '.join(repr(m.value) for m in enum)})"


class Goal(Base):
    __tablename__ = "goals"
    __table_args__ = (
        CheckConstraint("length(title) BETWEEN 1 AND 120", name="title_length"),
        CheckConstraint(_in_list("category", GoalCategory), name="category_valid"),
        CheckConstraint(_in_list("status", GoalStatus), name="status_valid"),
        CheckConstraint("priority BETWEEN 1 AND 3", name="priority_range"),
        CheckConstraint("parent_goal_id IS NULL OR parent_goal_id <> id", name="no_self_parent"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    category: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    # RESTRICT: deleting a goal must not silently orphan or erase children
    # (docs/DATABASE.md §7). No delete endpoint exists yet.
    parent_goal_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("goals.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    priority: Mapped[int] = mapped_column(Integer, nullable=False, default=2)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default=GoalStatus.ACTIVE.value, index=True
    )
    target_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow
    )
