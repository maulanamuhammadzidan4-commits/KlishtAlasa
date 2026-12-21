"""Persistent domain-level manual classification overrides.

Precedence (highest first): domain override > deterministic rule > ``unclassified``.

Stored activity rows keep a denormalized ``category`` / ``classification_source`` (they feed the
summary and the category filter). This module keeps them consistent with the overrides:

* PUT / PATCH (set): every row of the domain whose source is not ``user`` becomes the override
  category with source ``override``.
* DELETE: every row of the domain whose source is ``override`` falls back to the deterministic
  rule result (``rule``) or ``unclassified`` (``unknown``).
* Rows with the legacy source ``user`` (a per-event correction made before overrides existed) are
  never touched by an override change; they are explicit per-event decisions.
* Rows of other domains are never touched.
"""

from collections.abc import Iterable

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.errors import DomainValidationError, NotFoundError
from app.models.activity import ActivityCategory, ActivityEvent, ClassificationSource
from app.models.domain_override import DomainClassificationOverride as Override
from app.schemas.activity import normalize_domain
from app.services.classification import classify_domain

# SQLite limits bound variables per statement; batches are <= 100 domains, this is only a guard.
_IN_CHUNK = 500


def normalize_path_domain(raw: str) -> str:
    """Normalize a domain from a URL path/body; invalid input is a 422 on field ``domain``."""
    try:
        return normalize_domain(raw)
    except ValueError as exc:
        raise DomainValidationError(
            "The request is invalid.", [{"field": "domain", "issue": str(exc)}]
        ) from None


def load_overrides(db: Session, domains: Iterable[str]) -> dict[str, str]:
    """Overrides for ``domains`` in ONE query (chunked only past 500 domains). No per-event lookups."""
    unique = sorted(set(domains))
    found: dict[str, str] = {}
    for start in range(0, len(unique), _IN_CHUNK):
        chunk = unique[start : start + _IN_CHUNK]
        for domain, category in db.execute(
            select(Override.domain, Override.category).where(Override.domain.in_(chunk))
        ):
            found[domain] = category
    return found


def classify_with_overrides(
    domain: str, overrides: dict[str, str]
) -> tuple[ActivityCategory, ClassificationSource]:
    """override > rule > unclassified."""
    category = overrides.get(domain)
    if category is not None:
        return ActivityCategory(category), ClassificationSource.OVERRIDE
    return classify_domain(domain)


def list_overrides(db: Session, *, limit: int, offset: int) -> tuple[list[Override], int]:
    total = db.scalar(select(func.count()).select_from(Override)) or 0
    items = db.scalars(select(Override).order_by(Override.domain).limit(limit).offset(offset)).all()
    return list(items), total


def apply_override(db: Session, domain: str, category: str) -> tuple[Override, int, bool]:
    """Upsert the override and re-classify the domain's rows. Does NOT commit.

    Returns ``(override, affected_rows, created)``.
    """
    row = db.get(Override, domain)
    created = row is None
    if row is None:
        row = Override(domain=domain, category=category)
        db.add(row)
    else:
        row.category = category
    result = db.execute(
        update(ActivityEvent)
        .where(
            ActivityEvent.domain == domain,
            ActivityEvent.classification_source != ClassificationSource.USER.value,
        )
        .values(category=category, classification_source=ClassificationSource.OVERRIDE.value)
        .execution_options(synchronize_session=False)
    )
    return row, int(result.rowcount or 0), created


def set_override(db: Session, raw_domain: str, category: str) -> tuple[Override, int, bool]:
    domain = normalize_path_domain(raw_domain)
    row, affected, created = apply_override(db, domain, category)
    db.commit()
    db.refresh(row)
    return row, affected, created


def delete_override(db: Session, raw_domain: str) -> tuple[str, int]:
    """Remove the override; its rows fall back to the deterministic rule or ``unclassified``."""
    domain = normalize_path_domain(raw_domain)
    row = db.get(Override, domain)
    if row is None:
        raise NotFoundError("No classification override exists for this domain.")
    db.delete(row)
    category, source = classify_domain(domain)
    result = db.execute(
        update(ActivityEvent)
        .where(
            ActivityEvent.domain == domain,
            ActivityEvent.classification_source == ClassificationSource.OVERRIDE.value,
        )
        .values(category=category.value, classification_source=source.value)
        .execution_options(synchronize_session=False)
    )
    db.commit()
    return domain, int(result.rowcount or 0)

