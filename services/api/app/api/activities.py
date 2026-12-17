from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import AwareDatetime
from sqlalchemy.orm import Session

from app.core.errors import DomainValidationError
from app.core.extension_auth import ExtensionAuth
from app.db.session import get_db
from app.models.activity import ActivityCategory
from app.schemas.activity import (
    ActivityBatchIn,
    ActivityRead,
    ActivitySummary,
    ClassificationUpdate,
    IngestResult,
    normalize_domain,
)
from app.schemas.common import DataResponse, ErrorResponse, ListResponse, PageMeta
from app.services import activities as activity_service

DbSession = Annotated[Session, Depends(get_db)]

MAX_LIMIT = 100
DEFAULT_LIMIT = 50

_VALIDATION = {422: {"model": ErrorResponse, "description": "Validation failure"}}

# --- extension-facing (privileged) -------------------------------------------
extension_router = APIRouter(prefix="/extension", tags=["extension"])


@extension_router.post(
    "/activity-events",
    response_model=DataResponse[IngestResult],
    dependencies=[ExtensionAuth],
    responses={
        **_VALIDATION,
        401: {"model": ErrorResponse, "description": "Missing or invalid extension token"},
        403: {"model": ErrorResponse, "description": "Host or Origin not allowed"},
        409: {"model": ErrorResponse, "description": "Event ID reused with a different payload"},
        413: {"model": ErrorResponse, "description": "Request body too large"},
        503: {"model": ErrorResponse, "description": "Extension ingestion not configured"},
    },
)
def ingest_activity_events(batch: ActivityBatchIn, db: DbSession) -> DataResponse[IngestResult]:
    return DataResponse[IngestResult](data=activity_service.ingest_events(db, batch.events))


# --- frontend-facing ----------------------------------------------------------
router = APIRouter(prefix="/activities", tags=["activities"])


def _domain_filter(domain: str | None) -> str | None:
    if domain is None:
        return None
    try:
        return normalize_domain(domain)
    except ValueError as exc:
        raise DomainValidationError(
            "The request is invalid.", [{"field": "domain", "issue": str(exc)}]
        ) from None


@router.get("", response_model=ListResponse[ActivityRead], responses=_VALIDATION)
def list_activities(
    db: DbSession,
    start_at: AwareDatetime | None = None,
    end_at: AwareDatetime | None = None,
    category: ActivityCategory | None = None,
    domain: Annotated[str | None, Query(max_length=300)] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ListResponse[ActivityRead]:
    items, total = activity_service.list_activities(
        db,
        start_at=start_at,
        end_at=end_at,
        category=category.value if category else None,
        domain=_domain_filter(domain),
        limit=limit,
        offset=offset,
    )
    return ListResponse[ActivityRead](
        data=[ActivityRead.model_validate(a) for a in items],
        meta=PageMeta(limit=limit, offset=offset, total=total),
    )


# Declared before "/{activity_id}/..." routes; the paths do not collide, but
# keeping fixed paths first is the safe convention.
@router.get("/summary", response_model=DataResponse[ActivitySummary], responses=_VALIDATION)
def activity_summary(
    db: DbSession,
    start_at: AwareDatetime,
    end_at: AwareDatetime,
    domain_limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = 20,
) -> DataResponse[ActivitySummary]:
    return DataResponse[ActivitySummary](
        data=activity_service.summarize(
            db, start_at=start_at, end_at=end_at, domain_limit=domain_limit
        )
    )


@router.patch(
    "/{activity_id}/classification",
    response_model=DataResponse[ActivityRead],
    responses={404: {"model": ErrorResponse, "description": "Activity not found"}, **_VALIDATION},
)
def correct_classification(
    activity_id: UUID, payload: ClassificationUpdate, db: DbSession
) -> DataResponse[ActivityRead]:
    activity = activity_service.update_classification(db, activity_id, payload.category)
    return DataResponse[ActivityRead](data=ActivityRead.model_validate(activity))
