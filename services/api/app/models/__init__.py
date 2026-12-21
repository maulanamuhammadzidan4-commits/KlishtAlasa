"""ORM models. Import every model here so Alembic metadata sees it."""

from app.models.activity import (
    ActivityCategory,
    ActivityEvent,
    ActivitySource,
    ClassificationSource,
)
from app.models.domain_override import DomainClassificationOverride
from app.models.goal import Goal, GoalCategory, GoalStatus

__all__ = [
    "ActivityCategory",
    "ActivityEvent",
    "ActivitySource",
    "ClassificationSource",
    "DomainClassificationOverride",
    "Goal",
    "GoalCategory",
    "GoalStatus",
]
