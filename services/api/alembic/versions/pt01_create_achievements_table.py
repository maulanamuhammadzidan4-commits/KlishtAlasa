"""create achievements table (M4 Progress Tracker, manual achievements)

Revision ID: pt01
Revises: ai03
Create Date: 2026-12-22

Only a new table is created; nothing existing is altered. The distinct revision id
avoids colliding with other pending migrations; final ordering is resolved at
integration by changing ``down_revision``. No CHECK depends on the current time.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "pt01"
down_revision: Union[str, Sequence[str], None] = "ai03"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "achievements",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("goal_id", sa.String(length=36), nullable=True),
        sa.Column("category", sa.String(length=20), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("quantity", sa.Float(), nullable=True),
        sa.Column("unit", sa.String(length=30), nullable=True),
        sa.Column("score", sa.Float(), nullable=True),
        sa.Column("score_max", sa.Float(), nullable=True),
        sa.Column("achieved_at", sa.DateTime(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint(
            "category IN ('mathematics', 'english', 'japanese', 'academic', 'discipline')",
            name=op.f("ck_achievements_category_valid"),
        ),
        sa.CheckConstraint("length(title) BETWEEN 1 AND 120", name=op.f("ck_achievements_title_length")),
        sa.CheckConstraint("quantity IS NULL OR quantity > 0", name=op.f("ck_achievements_quantity_positive")),
        sa.CheckConstraint(
            "unit IS NULL OR length(unit) BETWEEN 1 AND 30", name=op.f("ck_achievements_unit_length")
        ),
        sa.CheckConstraint(
            "(quantity IS NULL) = (unit IS NULL)", name=op.f("ck_achievements_quantity_unit_pair")
        ),
        sa.CheckConstraint("score IS NULL OR score >= 0", name=op.f("ck_achievements_score_nonneg")),
        sa.CheckConstraint(
            "score_max IS NULL OR score_max > 0", name=op.f("ck_achievements_score_max_positive")
        ),
        sa.CheckConstraint("(score IS NULL) = (score_max IS NULL)", name=op.f("ck_achievements_score_pair")),
        sa.CheckConstraint(
            "score IS NULL OR score <= score_max", name=op.f("ck_achievements_score_within_max")
        ),
        sa.ForeignKeyConstraint(
            ["goal_id"],
            ["goals.id"],
            name=op.f("fk_achievements_goal_id_goals"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_achievements")),
    )
    op.create_index("ix_achievements_achieved_at", "achievements", ["achieved_at"])
    op.create_index(
        "ix_achievements_category_achieved_at", "achievements", ["category", "achieved_at"]
    )
    op.create_index(op.f("ix_achievements_goal_id"), "achievements", ["goal_id"])


def downgrade() -> None:
    op.drop_index(op.f("ix_achievements_goal_id"), table_name="achievements")
    op.drop_index("ix_achievements_category_achieved_at", table_name="achievements")
    op.drop_index("ix_achievements_achieved_at", table_name="achievements")
    op.drop_table("achievements")
