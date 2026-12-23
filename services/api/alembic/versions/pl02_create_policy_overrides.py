"""create policy_overrides table (M5 temporary per-domain overrides)

Revision ID: pl02
Revises: pl01
Create Date: 2026-12-23

Only a new table is created. Downgrade drops it, destroying override records.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "pl02"
down_revision: Union[str, Sequence[str], None] = "pl01"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "policy_overrides",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("policy_id", sa.String(length=36), nullable=False),
        sa.Column("domain", sa.String(length=253), nullable=False),
        sa.Column("reason", sa.String(length=500), nullable=False),
        sa.Column("duration_minutes", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("ended_at", sa.DateTime(), nullable=True),
        sa.CheckConstraint(
            "duration_minutes IN (5, 15, 30)", name=op.f("ck_policy_overrides_duration_valid")
        ),
        sa.CheckConstraint(
            "length(domain) BETWEEN 1 AND 253", name=op.f("ck_policy_overrides_domain_length")
        ),
        sa.CheckConstraint(
            "length(reason) BETWEEN 1 AND 500", name=op.f("ck_policy_overrides_reason_length")
        ),
        sa.CheckConstraint(
            "expires_at > created_at", name=op.f("ck_policy_overrides_expiry_after_creation")
        ),
        sa.CheckConstraint(
            "ended_at IS NULL OR ended_at >= created_at",
            name=op.f("ck_policy_overrides_end_after_creation"),
        ),
        sa.ForeignKeyConstraint(
            ["policy_id"],
            ["policies.id"],
            name=op.f("fk_policy_overrides_policy_id_policies"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_policy_overrides")),
    )
    op.create_index(
        "ix_policy_overrides_policy_id_expires_at",
        "policy_overrides",
        ["policy_id", "expires_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_policy_overrides_policy_id_expires_at", table_name="policy_overrides")
    op.drop_table("policy_overrides")
