"""Goal business logic. Routes stay thin; all rules live here."""

from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import (
    ConflictError,
    DomainValidationError,
    InvalidOperationError,
    NotFoundError,
)
from app.models.goal import Goal, GoalStatus
from app.schemas.goal import GoalCreate, GoalUpdate


def get_goal(db: Session, goal_id: UUID) -> Goal:
    goal = db.get(Goal, str(goal_id))
    if goal is None:
        raise NotFoundError("Goal not found.")
    return goal


def list_goals(
    db: Session,
    *,
    category: str | None,
    status: str | None,
    limit: int,
    offset: int,
) -> tuple[list[Goal], int]:
    stmt = select(Goal)
    if category is not None:
        stmt = stmt.where(Goal.category == category)
    if status is not None:
        stmt = stmt.where(Goal.status == status)

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    # Deterministic order so pagination is stable: newest first, id as tiebreaker.
    items = db.scalars(
        stmt.order_by(Goal.created_at.desc(), Goal.id).limit(limit).offset(offset)
    ).all()
    return list(items), total


def _validate_parent(db: Session, parent_goal_id: UUID | None, goal_id: str | None) -> None:
    """Parent must exist and must not create a cycle.

    ``goal_id`` is None when creating (a new goal cannot be anyone's ancestor).
    """
    if parent_goal_id is None:
        return
    parent_id = str(parent_goal_id)

    parent = db.get(Goal, parent_id)
    if parent is None:
        raise DomainValidationError(
            "The request is invalid.",
            [{"field": "parent_goal_id", "issue": "Parent goal does not exist."}],
        )
    if goal_id is None:
        return

    if parent_id == goal_id:
        raise InvalidOperationError(
            "A goal cannot be its own parent.",
            [{"field": "parent_goal_id", "issue": "A goal cannot be its own parent."}],
        )

    # Walk up from the proposed parent; reaching this goal means a cycle.
    seen: set[str] = set()
    cursor: Goal | None = parent
    while cursor is not None and cursor.id not in seen:
        if cursor.id == goal_id:
            raise InvalidOperationError(
                "Circular goal hierarchy is not allowed.",
                [{"field": "parent_goal_id", "issue": "Parent would create a circular hierarchy."}],
            )
        seen.add(cursor.id)
        cursor = db.get(Goal, cursor.parent_goal_id) if cursor.parent_goal_id else None


def create_goal(db: Session, data: GoalCreate) -> Goal:
    _validate_parent(db, data.parent_goal_id, None)
    goal = Goal(
        id=str(uuid4()),
        title=data.title,
        description=data.description,
        category=data.category,
        parent_goal_id=str(data.parent_goal_id) if data.parent_goal_id else None,
        priority=data.priority,
        status=GoalStatus.ACTIVE.value,
        target_date=data.target_date,
    )
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return goal


def update_goal(db: Session, goal_id: UUID, data: GoalUpdate) -> Goal:
    goal = get_goal(db, goal_id)
    changes = data.model_dump(exclude_unset=True)

    if "parent_goal_id" in changes:
        _validate_parent(db, data.parent_goal_id, goal.id)
        changes["parent_goal_id"] = (
            str(data.parent_goal_id) if data.parent_goal_id else None
        )

    for field, value in changes.items():
        setattr(goal, field, value)
    db.commit()
    db.refresh(goal)
    return goal


def archive_goal(db: Session, goal_id: UUID) -> Goal:
    goal = get_goal(db, goal_id)
    if goal.status == GoalStatus.ARCHIVED.value:
        raise ConflictError("Goal is already archived.")
    goal.status = GoalStatus.ARCHIVED.value
    db.commit()
    db.refresh(goal)
    return goal
