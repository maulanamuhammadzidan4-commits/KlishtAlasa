"""Policy lifecycle, evaluation and distribution.

Every mutation is a compare-and-swap on ``revision`` (and therefore on status),
written together with its audit event in one transaction.
"""

import hashlib
from collections.abc import Iterable
from uuid import UUID, uuid4

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, InvalidOperationError, NotFoundError
from app.db.types import utcnow
from app.models.policy import AuditEvent, Policy, PolicyCreator, PolicyStatus
from app.schemas.policy import ExtensionPolicy, ExtensionPolicySet, PolicyCreate, PolicyUpdate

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


def _audit(db: Session, action: str, policy_id: str, before: str | None, after: str, revision: int) -> None:
    db.add(
        AuditEvent(
            actor_type="user",
            action=action,
            resource_type="policy",
            resource_id=policy_id,
            event_metadata={"from_status": before, "to_status": after, "revision": revision},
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


def _apply(db: Session, row: Policy, revision: int, changes: dict, action: str) -> Policy:
    before, after = row.status, changes.get("status", row.status)
    result = db.execute(
        update(Policy)
        .where(Policy.id == row.id, Policy.revision == revision)
        .values(**changes, revision=revision + 1, updated_at=utcnow())
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        db.rollback()
        raise ConflictError(_STALE)
    _audit(db, action, row.id, before, after, revision + 1)
    db.commit()
    db.refresh(row)
    return row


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


def extension_policy_set(db: Session) -> ExtensionPolicySet:
    rows = db.scalars(
        select(Policy).where(Policy.status == PolicyStatus.ACTIVE.value).order_by(Policy.id)
    ).all()
    policies = [ExtensionPolicy.model_validate(row) for row in rows]
    fingerprint = ",".join(f"{p.id}:{p.revision}" for p in policies)
    return ExtensionPolicySet(
        generated_at=utcnow(),
        snapshot=hashlib.sha256(fingerprint.encode()).hexdigest(),
        policies=policies,
        blocked_domains=sorted({d for p in policies for d in p.rule_config.domains}),
    )
