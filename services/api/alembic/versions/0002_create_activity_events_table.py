"""create activity_events table

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-16

Browser foreground activity metadata only (no URL, query string, title or
content columns). Timestamps are naive UTC (UTCDateTime re-attaches UTC on read).
Plain SQLAlchemy types are used so the migration does not depend on app code.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0002"
down_revision: Union[str, Sequence[str], None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "activity_events",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("event_id", sa.String(length=36), nullable=False),
        sa.Column("source", sa.String(length=20), nullable=False),
        sa.Column("browser", sa.String(length=32), nullable=False),
        sa.Column("domain", sa.String(length=253), nullable=False),
        sa.Column("started_at", sa.DateTime(), nullable=False),
        sa.Column("ended_at", sa.DateTime(), nullable=False),
        sa.Column("duration_seconds", sa.Integer(), nullable=False),
        sa.Column("category", sa.String(length=20), nullable=False),
        sa.Column("classification_source", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint("source IN ('browser')", name=op.f("ck_activity_events_source_valid")),
        sa.CheckConstraint(
            "category IN ('learning', 'research', 'entertainment', 'communication', 'other', 'unclassified')",
            name=op.f("ck_activity_events_category_valid"),
        ),
        sa.CheckConstraint(
            "classification_source IN ('rule', 'user', 'unknown')",
            name=op.f("ck_activity_events_classification_source_valid"),
        ),
        sa.CheckConstraint(
            "duration_seconds >= 0", name=op.f("ck_activity_events_duration_non_negative")
        ),
        sa.CheckConstraint("ended_at > started_at", name=op.f("ck_activity_events_interval_ordered")),
        sa.CheckConstraint(
            "length(domain) BETWEEN 1 AND 253", name=op.f("ck_activity_events_domain_length")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_activity_events")),
    )
    with op.batch_alter_table("activity_events", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_activity_events_event_id"), ["event_id"], unique=True)
        batch_op.create_index(batch_op.f("ix_activity_events_started_at"), ["started_at"], unique=False)
        batch_op.create_index(
            batch_op.f("ix_activity_events_domain_started_at"), ["domain", "started_at"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_activity_events_category_started_at"),
            ["category", "started_at"],
            unique=False,
        )


def downgrade() -> None:
    with op.batch_alter_table("activity_events", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_activity_events_category_started_at"))
        batch_op.drop_index(batch_op.f("ix_activity_events_domain_started_at"))
        batch_op.drop_index(batch_op.f("ix_activity_events_started_at"))
        batch_op.drop_index(batch_op.f("ix_activity_events_event_id"))

    op.drop_table("activity_events")
