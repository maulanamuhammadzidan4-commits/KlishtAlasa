"""ORM models. Import every model here so Alembic metadata sees it."""

from app.models.achievement import Achievement
from app.models.activity import (
    ActivityCategory,
    ActivityEvent,
    ActivitySource,
    ClassificationSource,
)
from app.models.conversation import Conversation, ConversationMessage
from app.models.domain_override import DomainClassificationOverride
from app.models.goal import Goal, GoalCategory, GoalStatus
from app.models.policy import (
    AuditEvent,
    Policy,
    PolicyCreator,
    PolicyOverride,
    PolicyRuleType,
    PolicyStatus,
)
from app.models.recommendation import Recommendation, RecommendationKind, RecommendationStatus
from app.models.source import DocumentChunk, SourceDocument, SourceStatus

__all__ = [
    "Achievement",
    "ActivityCategory",
    "ActivityEvent",
    "ActivitySource",
    "AuditEvent",
    "ClassificationSource",
    "Conversation",
    "ConversationMessage",
    "DomainClassificationOverride",
    "DocumentChunk",
    "Goal",
    "GoalCategory",
    "GoalStatus",
    "Policy",
    "PolicyCreator",
    "PolicyOverride",
    "PolicyRuleType",
    "PolicyStatus",
    "Recommendation",
    "RecommendationKind",
    "RecommendationStatus",
    "SourceDocument",
    "SourceStatus",
]
