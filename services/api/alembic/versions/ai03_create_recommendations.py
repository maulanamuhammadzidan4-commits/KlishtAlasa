"""create recommendations

Revision ID: ai03
Revises: ai02
Create Date: 2026-12-22
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "ai03"
down_revision: Union[str, Sequence[str], None] = "ai02"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "recommendations",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("rationale", sa.Text(), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("evidence", sa.JSON(), nullable=True),
        sa.Column("conversation_id", sa.String(length=36), nullable=True),
        sa.Column("model", sa.String(length=100), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("decided_at", sa.DateTime(), nullable=True),
        sa.Column("completed_at", sa.DateTime(), nullable=True),
        sa.CheckConstraint(
            "kind IN ('goal', 'schedule', 'policy', 'study', 'general')",
            name=op.f("ck_recommendations_kind_valid"),
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'accepted', 'edited', 'rejected', 'expired', 'completed')",
            name=op.f("ck_recommendations_status_valid"),
        ),
        sa.CheckConstraint(
            "length(title) BETWEEN 1 AND 120", name=op.f("ck_recommendations_title_length")
        ),
        sa.ForeignKeyConstraint(
            ["conversation_id"],
            ["conversations.id"],
            name=op.f("fk_recommendations_conversation_id_conversations"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_recommendations")),
    )
    op.create_index(op.f("ix_recommendations_kind"), "recommendations", ["kind"])
    op.create_index(op.f("ix_recommendations_status"), "recommendations", ["status"])
    op.create_index(op.f("ix_recommendations_conversation_id"), "recommendations", ["conversation_id"])
    op.create_index(op.f("ix_recommendations_created_at"), "recommendations", ["created_at"])


def downgrade() -> None:
    op.drop_index(op.f("ix_recommendations_created_at"), table_name="recommendations")
    op.drop_index(op.f("ix_recommendations_conversation_id"), table_name="recommendations")
    op.drop_index(op.f("ix_recommendations_status"), table_name="recommendations")
    op.drop_index(op.f("ix_recommendations_kind"), table_name="recommendations")
    op.drop_table("recommendations")
