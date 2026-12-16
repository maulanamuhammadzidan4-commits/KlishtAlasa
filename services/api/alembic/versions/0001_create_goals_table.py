"""create goals table

Revision ID: 0001
Revises:
Create Date: 2026-12-15

Timestamps are stored as naive UTC (the application's UTCDateTime type
re-attaches UTC on read). The migration intentionally uses plain SQLAlchemy
types so it does not depend on application code.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0001"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "goals",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("category", sa.String(length=20), nullable=False),
        sa.Column("parent_goal_id", sa.String(length=36), nullable=True),
        sa.Column("priority", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("target_date", sa.Date(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint(
            "category IN ('mathematics', 'english', 'japanese', 'academic', 'discipline')",
            name=op.f("ck_goals_category_valid"),
        ),
        sa.CheckConstraint(
            "status IN ('active', 'completed', 'archived')",
            name=op.f("ck_goals_status_valid"),
        ),
        sa.CheckConstraint(
            "length(title) BETWEEN 1 AND 120", name=op.f("ck_goals_title_length")
        ),
        sa.CheckConstraint(
            "parent_goal_id IS NULL OR parent_goal_id <> id",
            name=op.f("ck_goals_no_self_parent"),
        ),
        sa.CheckConstraint(
            "priority BETWEEN 1 AND 3", name=op.f("ck_goals_priority_range")
        ),
        sa.ForeignKeyConstraint(
            ["parent_goal_id"],
            ["goals.id"],
            name=op.f("fk_goals_parent_goal_id_goals"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_goals")),
    )
    with op.batch_alter_table("goals", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_goals_category"), ["category"], unique=False)
        batch_op.create_index(
            batch_op.f("ix_goals_parent_goal_id"), ["parent_goal_id"], unique=False
        )
        batch_op.create_index(batch_op.f("ix_goals_status"), ["status"], unique=False)


def downgrade() -> None:
    with op.batch_alter_table("goals", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_goals_status"))
        batch_op.drop_index(batch_op.f("ix_goals_parent_goal_id"))
        batch_op.drop_index(batch_op.f("ix_goals_category"))

    op.drop_table("goals")
