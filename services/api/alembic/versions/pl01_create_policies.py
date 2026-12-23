"""create policies and audit_events tables (M5 Policy & Restriction Engine)

Revision ID: pl01
Revises: pt01
Create Date: 2026-12-23

Only new tables are created. Downgrade drops them, destroying policies and audit
history.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "pl01"
down_revision: Union[str, Sequence[str], None] = "pt01"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "policies",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=10), nullable=False),
        sa.Column("rule_type", sa.String(length=30), nullable=False),
        sa.Column("rule_config", sa.JSON(), nullable=False),
        sa.Column("rule_config_version", sa.Integer(), nullable=False),
        sa.Column("created_by", sa.String(length=10), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("approved_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint(
            "status IN ('draft', 'active', 'paused')", name=op.f("ck_policies_status_valid")
        ),
        sa.CheckConstraint("rule_type IN ('block_domains')", name=op.f("ck_policies_rule_type_valid")),
        sa.CheckConstraint("created_by IN ('user', 'ai')", name=op.f("ck_policies_created_by_valid")),
        sa.CheckConstraint("length(name) BETWEEN 1 AND 120", name=op.f("ck_policies_name_length")),
        sa.CheckConstraint("revision >= 1", name=op.f("ck_policies_revision_positive")),
        sa.CheckConstraint(
            "(status = 'draft') = (approved_at IS NULL)",
            name=op.f("ck_policies_approval_matches_status"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_policies")),
    )
    op.create_index("ix_policies_status", "policies", ["status"])
    op.create_table(
        "audit_events",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("actor_type", sa.String(length=10), nullable=False),
        sa.Column("action", sa.String(length=40), nullable=False),
        sa.Column("resource_type", sa.String(length=20), nullable=False),
        sa.Column("resource_id", sa.String(length=36), nullable=False),
        sa.Column("occurred_at", sa.DateTime(), nullable=False),
        sa.Column("metadata", sa.JSON(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_audit_events")),
    )
    op.create_index(
        "ix_audit_events_resource_type_resource_id",
        "audit_events",
        ["resource_type", "resource_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_audit_events_resource_type_resource_id", table_name="audit_events")
    op.drop_table("audit_events")
    op.drop_index("ix_policies_status", table_name="policies")
    op.drop_table("policies")
