from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response
from pydantic import AwareDatetime
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.goal import GoalCategory
from app.schemas.achievement import (
    AchievementCreate,
    AchievementRead,
    AchievementSummary,
    AchievementUpdate,
    SummaryBucket,
)
from app.schemas.common import DataResponse, ErrorResponse, ListResponse, PageMeta
from app.services import achievements as service

router = APIRouter(prefix="/achievements", tags=["achievements"])

DbSession = Annotated[Session, Depends(get_db)]

_NOT_FOUND = {404: {"model": ErrorResponse, "description": "Achievement not found"}}
_INVALID = {422: {"model": ErrorResponse, "description": "Validation failure"}}

MAX_LIMIT = 100
DEFAULT_LIMIT = 50


@router.get("", response_model=ListResponse[AchievementRead], responses=_INVALID)
def list_achievements(
    db: DbSession,
    category: GoalCategory | None = None,
    goal_id: UUID | None = None,
    start_at: AwareDatetime | None = None,
    end_at: AwareDatetime | None = None,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ListResponse[AchievementRead]:
    items, total = service.list_achievements(
        db,
        category=category.value if category else None,
        goal_id=goal_id,
        start_at=start_at,
        end_at=end_at,
        limit=limit,
        offset=offset,
    )
    return ListResponse[AchievementRead](
        data=[AchievementRead.model_validate(a) for a in items],
        meta=PageMeta(limit=limit, offset=offset, total=total),
    )


@router.post("", response_model=DataResponse[AchievementRead], status_code=201, responses=_INVALID)
def create_achievement(payload: AchievementCreate, db: DbSession) -> DataResponse[AchievementRead]:
    return DataResponse[AchievementRead](
        data=AchievementRead.model_validate(service.create_achievement(db, payload))
    )


# Fixed path: declared before "/{achievement_id}" so it is never read as an id.
@router.get("/summary", response_model=DataResponse[AchievementSummary], responses=_INVALID)
def achievement_summary(
    db: DbSession,
    start_at: AwareDatetime,
    end_at: AwareDatetime,
    category: GoalCategory | None = None,
    goal_id: UUID | None = None,
    bucket: SummaryBucket = "none",
    tz: Annotated[str, Query(alias="timezone", min_length=1, max_length=64)] = "UTC",
) -> DataResponse[AchievementSummary]:
    return DataResponse[AchievementSummary](
        data=service.summarize(
            db,
            start_at=start_at,
            end_at=end_at,
            category=category.value if category else None,
            goal_id=goal_id,
            bucket=bucket,
            timezone_name=tz,
        )
    )


@router.get(
    "/{achievement_id}",
    response_model=DataResponse[AchievementRead],
    responses={**_NOT_FOUND, **_INVALID},
)
def get_achievement(achievement_id: UUID, db: DbSession) -> DataResponse[AchievementRead]:
    return DataResponse[AchievementRead](
        data=AchievementRead.model_validate(service.get_achievement(db, achievement_id))
    )


@router.patch(
    "/{achievement_id}",
    response_model=DataResponse[AchievementRead],
    responses={**_NOT_FOUND, **_INVALID},
)
def update_achievement(
    achievement_id: UUID, payload: AchievementUpdate, db: DbSession
) -> DataResponse[AchievementRead]:
    return DataResponse[AchievementRead](
        data=AchievementRead.model_validate(service.update_achievement(db, achievement_id, payload))
    )


@router.delete("/{achievement_id}", status_code=204, responses={**_NOT_FOUND, **_INVALID})
def delete_achievement(achievement_id: UUID, db: DbSession) -> Response:
    service.delete_achievement(db, achievement_id)
    return Response(status_code=204)
