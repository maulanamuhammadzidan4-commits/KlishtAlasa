"""Policy and audit models (docs/M5_POLICY_CONTRACT.md)."""

from datetime import datetime
from enum import StrEnum
from uuid import uuid4

from sqlalchemy import JSON, CheckConstraint, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base
from app.db.types import UTCDateTime, utcnow


class PolicyStatus(StrEnum):
    DRAFT = "draft"
    ACTIVE = "active"
    PAUSED = "paused"


class PolicyRuleType(StrEnum):
    BLOCK_DOMAINS = "block_domains"


class PolicyCreator(StrEnum):
    USER = "user"
    AI = "ai"


def _in_list(column: str, enum: type[StrEnum]) -> str:
    return f"{column} IN ({', '.join(repr(m.value) for m in enum)})"


class Policy(Base):
    __tablename__ = "policies"
    __table_args__ = (
        CheckConstraint(_in_list("status", PolicyStatus), name="status_valid"),
        CheckConstraint(_in_list("rule_type", PolicyRuleType), name="rule_type_valid"),
        CheckConstraint(_in_list("created_by", PolicyCreator), name="created_by_valid"),
        CheckConstraint("length(name) BETWEEN 1 AND 120", name="name_length"),
        CheckConstraint("revision >= 1", name="revision_positive"),
        # A draft has no approval; an approved (active/paused) policy always has one.
        CheckConstraint("(status = 'draft') = (approved_at IS NULL)", name="approval_matches_status"),
        Index("ix_policies_status", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(10), nullable=False)
    rule_type: Mapped[str] = mapped_column(String(30), nullable=False)
    rule_config: Mapped[dict] = mapped_column(JSON, nullable=False)
    rule_config_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_by: Mapped[str] = mapped_column(String(10), nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    approved_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)


OVERRIDE_DURATIONS = (5, 15, 30)


class PolicyOverride(Base):
    """Temporary exception for one domain within one policy. Rows are never deleted."""

    __tablename__ = "policy_overrides"
    __table_args__ = (
        CheckConstraint("duration_minutes IN (5, 15, 30)", name="duration_valid"),
        CheckConstraint("length(domain) BETWEEN 1 AND 253", name="domain_length"),
        CheckConstraint("length(reason) BETWEEN 1 AND 500", name="reason_length"),
        CheckConstraint("expires_at > created_at", name="expiry_after_creation"),
        CheckConstraint("ended_at IS NULL OR ended_at >= created_at", name="end_after_creation"),
        Index("ix_policy_overrides_policy_id_expires_at", "policy_id", "expires_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    policy_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("policies.id", ondelete="RESTRICT"), nullable=False
    )
    domain: Mapped[str] = mapped_column(String(253), nullable=False)
    reason: Mapped[str] = mapped_column(String(500), nullable=False)
    duration_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)


class AuditEvent(Base):
    __tablename__ = "audit_events"
    __table_args__ = (Index("ix_audit_events_resource_type_resource_id", "resource_type", "resource_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    actor_type: Mapped[str] = mapped_column(String(10), nullable=False)
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    resource_type: Mapped[str] = mapped_column(String(20), nullable=False)
    resource_id: Mapped[str] = mapped_column(String(36), nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    # "metadata" is reserved on declarative classes, hence the attribute name.
    event_metadata: Mapped[dict] = mapped_column("metadata", JSON, nullable=False)
