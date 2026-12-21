"""create domain_classification_overrides table; allow classification_source 'override'

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-20

Adds the persistent domain-level manual classification overrides and extends the
activity_events.classification_source CHECK constraint with 'override'.

Existing activity_events rows are preserved untouched (the CHECK is only widened).
SQLite cannot alter a CHECK constraint in place, so batch mode recreates the table and
copies every row; this is safe on existing installations and covered by a test that
upgrades a database containing rows. Plain SQLAlchemy types keep this migration
independent of application code.

Downgrade converts 'override' rows back to 'user' (they are manual decisions) before the
narrower CHECK is restored, so no row is lost or rejected.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0003"
down_revision: Union[str, Sequence[str], None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_CK = "ck_activity_events_classification_source_valid"
_NEW = "classification_source IN ('rule', 'user', 'unknown', 'override')"
_OLD = "classification_source IN ('rule', 'user', 'unknown')"


def upgrade() -> None:
    op.create_table(
        "domain_classification_overrides",
        sa.Column("domain", sa.String(length=253), nullable=False),
        sa.Column("category", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint(
            "category IN ('learning', 'research', 'entertainment', 'communication', 'other', 'unclassified')",
            name=op.f("ck_domain_classification_overrides_category_valid"),
        ),
        sa.CheckConstraint(
            "length(domain) BETWEEN 1 AND 253",
            name=op.f("ck_domain_classification_overrides_domain_length"),
        ),
        sa.CheckConstraint(
            "domain = lower(domain)", name=op.f("ck_domain_classification_overrides_domain_lowercase")
        ),
        sa.PrimaryKeyConstraint("domain", name=op.f("pk_domain_classification_overrides")),
    )
    with op.batch_alter_table("activity_events", schema=None) as batch_op:
        batch_op.drop_constraint(op.f(_CK), type_="check")
        batch_op.create_check_constraint(op.f(_CK), _NEW)


def downgrade() -> None:
    # 'override' rows are manual decisions: keep them as 'user' instead of losing or rejecting them.
    op.execute("UPDATE activity_events SET classification_source = 'user' WHERE classification_source = 'override'")
    with op.batch_alter_table("activity_events", schema=None) as batch_op:
        batch_op.drop_constraint(op.f(_CK), type_="check")
        batch_op.create_check_constraint(op.f(_CK), _OLD)
    op.drop_table("domain_classification_overrides")
