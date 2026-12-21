from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.activity import (
    DomainOverrideApplied,
    DomainOverrideRead,
    DomainOverrideRemoved,
    DomainOverrideUpsert,
)
from app.schemas.common import DataResponse, ErrorResponse, ListResponse, PageMeta
from app.services import domain_overrides as service

router = APIRouter(prefix="/domain-classification-overrides", tags=["domain-classification-overrides"])

DbSession = Annotated[Session, Depends(get_db)]

MAX_LIMIT = 100
DEFAULT_LIMIT = 50

_VALIDATION = {422: {"model": ErrorResponse, "description": "Invalid domain or category"}}


@router.get("", response_model=ListResponse[DomainOverrideRead], responses=_VALIDATION)
def list_overrides(
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ListResponse[DomainOverrideRead]:
    items, total = service.list_overrides(db, limit=limit, offset=offset)
    return ListResponse[DomainOverrideRead](
        data=[DomainOverrideRead.model_validate(i) for i in items],
        meta=PageMeta(limit=limit, offset=offset, total=total),
    )


@router.put(
    "/{domain}",
    response_model=DataResponse[DomainOverrideApplied],
    responses={201: {"description": "Override created"}, **_VALIDATION},
)
def put_override(
    domain: str, payload: DomainOverrideUpsert, response: Response, db: DbSession
) -> DataResponse[DomainOverrideApplied]:
    row, affected, created = service.set_override(db, domain, payload.category)
    response.status_code = 201 if created else 200
    return DataResponse[DomainOverrideApplied](
        data=DomainOverrideApplied(
            **DomainOverrideRead.model_validate(row).model_dump(), affected_activities=affected
        )
    )


@router.delete(
    "/{domain}",
    response_model=DataResponse[DomainOverrideRemoved],
    responses={404: {"model": ErrorResponse, "description": "No override for this domain"}, **_VALIDATION},
)
def delete_override(domain: str, db: DbSession) -> DataResponse[DomainOverrideRemoved]:
    normalized, affected = service.delete_override(db, domain)
    return DataResponse[DomainOverrideRemoved](
        data=DomainOverrideRemoved(domain=normalized, affected_activities=affected)
    )
