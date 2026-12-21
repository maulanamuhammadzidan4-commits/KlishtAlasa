"""DomainClassificationOverride ORM model (docs/DATABASE.md: domain_classification_overrides).

A user's manual classification of a whole (normalized) domain. Takes precedence over the
deterministic rules in app/services/classification.py. Only a normalized hostname and a
category are stored: no URL, title or content.
"""

from datetime import datetime

from sqlalchemy import CheckConstraint, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base
from app.db.types import UTCDateTime, utcnow
from app.models.activity import ActivityCategory, _in_list


class DomainClassificationOverride(Base):
    __tablename__ = "domain_classification_overrides"
    __table_args__ = (
        CheckConstraint(_in_list("category", ActivityCategory), name="category_valid"),
        CheckConstraint("length(domain) BETWEEN 1 AND 253", name="domain_length"),
        # The primary key is the uniqueness guarantee; this makes "one row per domain" immune to
        # case variants even if a future code path forgets to normalize.
        CheckConstraint("domain = lower(domain)", name="domain_lowercase"),
    )

    domain: Mapped[str] = mapped_column(String(253), primary_key=True)
    category: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow
    )
