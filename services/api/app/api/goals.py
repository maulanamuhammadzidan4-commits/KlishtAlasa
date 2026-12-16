from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.goal import GoalCategory, GoalStatus
from app.schemas.common import DataResponse, ErrorResponse, ListResponse, PageMeta
from app.schemas.goal import GoalCreate, GoalRead, GoalUpdate
from app.services import goals as goal_service

router = APIRouter(prefix="/goals", tags=["goals"])

DbSession = Annotated[Session, Depends(get_db)]

_NOT_FOUND = {404: {"model": ErrorResponse, "description": "Goal not found"}}
_INVALID = {
    400: {"model": ErrorResponse, "description": "Domain rule violated (e.g. circular hierarchy)"},
    422: {"model": ErrorResponse, "description": "Validation failure"},
}

MAX_LIMIT = 100
DEFAULT_LIMIT = 50


@router.get("", response_model=ListResponse[GoalRead], responses={422: _INVALID[422]})
def list_goals(
    db: DbSession,
    category: GoalCategory | None = None,
    status: GoalStatus | None = None,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ListResponse[GoalRead]:
    items, total = goal_service.list_goals(
        db,
        category=category.value if category else None,
        status=status.value if status else None,
        limit=limit,
        offset=offset,
    )
    return ListResponse[GoalRead](
        data=[GoalRead.model_validate(g) for g in items],
        meta=PageMeta(limit=limit, offset=offset, total=total),
    )


@router.post("", response_model=DataResponse[GoalRead], status_code=201, responses=_INVALID)
def create_goal(payload: GoalCreate, db: DbSession) -> DataResponse[GoalRead]:
    goal = goal_service.create_goal(db, payload)
    return DataResponse[GoalRead](data=GoalRead.model_validate(goal))


@router.get("/{goal_id}", response_model=DataResponse[GoalRead], responses={**_NOT_FOUND, 422: _INVALID[422]})
def get_goal(goal_id: UUID, db: DbSession) -> DataResponse[GoalRead]:
    goal = goal_service.get_goal(db, goal_id)
    return DataResponse[GoalRead](data=GoalRead.model_validate(goal))


@router.patch("/{goal_id}", response_model=DataResponse[GoalRead], responses={**_NOT_FOUND, **_INVALID})
def update_goal(goal_id: UUID, payload: GoalUpdate, db: DbSession) -> DataResponse[GoalRead]:
    goal = goal_service.update_goal(db, goal_id, payload)
    return DataResponse[GoalRead](data=GoalRead.model_validate(goal))


@router.post(
    "/{goal_id}/archive",
    response_model=DataResponse[GoalRead],
    responses={**_NOT_FOUND, 409: {"model": ErrorResponse, "description": "Already archived"}},
)
def archive_goal(goal_id: UUID, db: DbSession) -> DataResponse[GoalRead]:
    goal = goal_service.archive_goal(db, goal_id)
    return DataResponse[GoalRead](data=GoalRead.model_validate(goal))
