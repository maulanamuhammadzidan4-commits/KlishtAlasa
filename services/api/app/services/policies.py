"""Policy lifecycle, evaluation and distribution.

Every mutation is a compare-and-swap on ``revision`` (and therefore on status),
written together with its audit event in one transaction.
"""

import hashlib
from collections.abc import Iterable
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.errors import (
    ConflictError,
    DomainValidationError,
    InvalidOperationError,
    NotFoundError,
)
from app.db.types import utcnow
from app.models.policy import (
    AuditEvent,
    Policy,
    PolicyCreator,
    PolicyOverride,
    PolicyStatus,
)
from app.schemas.policy import (
    ExtensionException,
    ExtensionPolicy,
    ExtensionPolicySet,
    OverrideCreate,
    PolicyCreate,
    PolicyUpdate,
)

# action -> (required current status, new status, audit action)
TRANSITIONS = {
    "approve": (PolicyStatus.DRAFT, PolicyStatus.ACTIVE, "policy.approved"),
    "pause": (PolicyStatus.ACTIVE, PolicyStatus.PAUSED, "policy.paused"),
    "resume": (PolicyStatus.PAUSED, PolicyStatus.ACTIVE, "policy.resumed"),
}
_STALE = "The policy was changed since this revision. Reload it and try again."


def is_blocked(host: str, blocked_domains: Iterable[str]) -> bool:
    """Reference matching rule for normalized hosts: exact domain or subdomain."""
    return any(host == domain or host.endswith(f".{domain}") for domain in blocked_domains)


def is_host_blocked(host: str, policy_set: ExtensionPolicySet, at: datetime) -> bool:
    """Reference evaluation: blocked if any policy covers the host without a live exception."""
    return any(
        is_blocked(host, policy.rule_config.domains)
        and not is_blocked(host, [e.domain for e in policy.exceptions if at < e.expires_at])
        for policy in policy_set.policies
    )


def live_overrides(
    db: Session, policy_ids: list[str], now: datetime | None = None
) -> dict[str, list[PolicyOverride]]:
    """Overrides neither ended nor expired, grouped by policy (one query)."""
    grouped: dict[str, list[PolicyOverride]] = {policy_id: [] for policy_id in policy_ids}
    rows = db.scalars(
        select(PolicyOverride)
        .where(
            PolicyOverride.policy_id.in_(policy_ids),
            PolicyOverride.ended_at.is_(None),
            PolicyOverride.expires_at > (now or utcnow()),
        )
        .order_by(PolicyOverride.expires_at, PolicyOverride.id)
    )
    for row in rows:
        grouped[row.policy_id].append(row)
    return grouped


def get_policy(db: Session, policy_id: UUID | str) -> Policy:
    row = db.get(Policy, str(policy_id))
    if row is None:
        raise NotFoundError("Policy not found.")
    return row


def list_policies(
    db: Session, *, status: str | None, limit: int, offset: int
) -> tuple[list[Policy], int]:
    where = [Policy.status == status] if status else []
    total = db.scalar(select(func.count()).select_from(Policy).where(*where)) or 0
    items = db.scalars(
        select(Policy)
        .where(*where)
        .order_by(Policy.created_at.desc(), Policy.id)
        .limit(limit)
        .offset(offset)
    ).all()
    return list(items), total


def _audit(
    db: Session,
    action: str,
    policy_id: str,
    before: str | None,
    after: str,
    revision: int,
    **extra: str,
) -> None:
    db.add(
        AuditEvent(
            actor_type="user",
            action=action,
            resource_type="policy",
            resource_id=policy_id,
            event_metadata={"from_status": before, "to_status": after, "revision": revision, **extra},
        )
    )


def create_policy(db: Session, data: PolicyCreate) -> Policy:
    row = Policy(
        id=str(uuid4()),
        name=data.name,
        description=data.description,
        status=PolicyStatus.DRAFT.value,
        rule_type=data.rule_type.value,
        rule_config=data.rule_config.model_dump(),
        created_by=PolicyCreator.USER.value,
    )
    db.add(row)
    _audit(db, "policy.created", row.id, None, row.status, 1)
    db.commit()
    return row


def _bump(db: Session, row: Policy, revision: int, changes: dict) -> None:
    """Compare-and-swap on revision. Runs first so it takes SQLite's write lock."""
    result = db.execute(
        update(Policy)
        .where(Policy.id == row.id, Policy.revision == revision)
        .values(**changes, revision=revision + 1, updated_at=utcnow())
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        db.rollback()
        raise ConflictError(_STALE)


def _commit(db: Session, row: Policy) -> Policy:
    db.commit()
    db.refresh(row)
    return row


def _apply(db: Session, row: Policy, revision: int, changes: dict, action: str) -> Policy:
    before, after = row.status, changes.get("status", row.status)
    _bump(db, row, revision, changes)
    _audit(db, action, row.id, before, after, revision + 1)
    if before == PolicyStatus.ACTIVE and after != PolicyStatus.ACTIVE:
        now = utcnow()
        cause = "policy_paused" if after == PolicyStatus.PAUSED else "rule_changed"
        for override in live_overrides(db, [row.id], now)[row.id]:
            override.ended_at = now
            _audit(
                db, "policy.override_ended", row.id, before, after, revision + 1,
                override_id=override.id, cause=cause,
            )
    return _commit(db, row)


def update_policy(db: Session, policy_id: UUID, data: PolicyUpdate) -> Policy:
    row = get_policy(db, policy_id)
    if row.revision != data.revision:
        raise ConflictError(_STALE)
    sent = data.model_dump(mode="json", exclude_unset=True, exclude={"revision"})
    changes = {key: value for key, value in sent.items() if getattr(row, key) != value}
    if not changes:
        return row
    # Approval covers one specific rule: a different rule needs a new approval.
    if {"rule_type", "rule_config"} & changes.keys():
        changes.update(status=PolicyStatus.DRAFT.value, approved_at=None)
    return _apply(db, row, data.revision, changes, "policy.updated")


def transition_policy(db: Session, policy_id: UUID, action: str, revision: int) -> Policy:
    required, new_status, audit_action = TRANSITIONS[action]
    row = get_policy(db, policy_id)
    if row.revision != revision:
        raise ConflictError(_STALE)
    if row.status != required:
        raise InvalidOperationError(f"Cannot {action} a policy that is {row.status}.")
    changes: dict = {"status": new_status.value}
    if action == "approve":
        changes["approved_at"] = utcnow()
    return _apply(db, row, revision, changes, audit_action)


def create_override(db: Session, policy_id: UUID, data: OverrideCreate) -> Policy:
    row = get_policy(db, policy_id)
    if row.revision != data.revision:
        raise ConflictError(_STALE)
    if row.status != PolicyStatus.ACTIVE:
        raise InvalidOperationError(f"Cannot override a policy that is {row.status}.")
    if not is_blocked(data.domain, row.rule_config["domains"]):
        raise DomainValidationError(
            "The request is invalid.",
            [{"field": "domain", "issue": "Domain is not covered by this policy."}],
        )
    _bump(db, row, data.revision, {})
    now = utcnow()
    if any(o.domain == data.domain for o in live_overrides(db, [row.id], now)[row.id]):
        db.rollback()
        raise ConflictError("A live override already exists for this domain.")
    override = PolicyOverride(
        id=str(uuid4()),
        policy_id=row.id,
        domain=data.domain,
        reason=data.reason,
        duration_minutes=data.duration_minutes,
        created_at=now,
        expires_at=now + timedelta(minutes=data.duration_minutes),
    )
    db.add(override)
    _audit(
        db, "policy.override_created", row.id, row.status, row.status, data.revision + 1,
        override_id=override.id,
    )
    return _commit(db, row)


def end_override(db: Session, policy_id: UUID, override_id: UUID, revision: int) -> Policy:
    row = get_policy(db, policy_id)
    override = db.get(PolicyOverride, str(override_id))
    if override is None or override.policy_id != row.id:
        raise NotFoundError("Override not found.")
    if row.revision != revision:
        raise ConflictError(_STALE)
    now = utcnow()
    if override.ended_at is not None or override.expires_at <= now:
        raise InvalidOperationError("The override has already ended or expired.")
    _bump(db, row, revision, {})
    override.ended_at = now
    _audit(
        db, "policy.override_ended", row.id, row.status, row.status, revision + 1,
        override_id=override.id, cause="user",
    )
    return _commit(db, row)


def extension_policy_set(db: Session) -> ExtensionPolicySet:
    rows = db.scalars(
        select(Policy).where(Policy.status == PolicyStatus.ACTIVE.value).order_by(Policy.id)
    ).all()
    now = utcnow()
    exceptions = live_overrides(db, [row.id for row in rows], now)
    policies = [
        ExtensionPolicy(
            id=row.id,
            name=row.name,
            revision=row.revision,
            rule_type=row.rule_type,
            rule_config_version=row.rule_config_version,
            rule_config=row.rule_config,
            exceptions=[ExtensionException.model_validate(o) for o in exceptions[row.id]],
        )
        for row in rows
    ]
    fingerprint = ",".join(
        f"{p.id}:{p.revision}:{'+'.join(str(e.id) for e in p.exceptions)}" for p in policies
    )
    return ExtensionPolicySet(
        generated_at=now,
        snapshot=hashlib.sha256(fingerprint.encode()).hexdigest(),
        policies=policies,
        blocked_domains=sorted({d for p in policies for d in p.rule_config.domains}),
    )
