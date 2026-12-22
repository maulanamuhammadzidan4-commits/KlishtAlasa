from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.ai.factory import ProviderFactory, get_provider_factory
from app.db.session import get_db
from app.models.recommendation import RecommendationKind, RecommendationStatus
from app.schemas.common import DataResponse, ErrorResponse, ListResponse, PageMeta
from app.schemas.recommendation import DecisionRequest, GenerateRequest, RecommendationRead
from app.services import recommendations as service

router = APIRouter(prefix="/recommendations", tags=["recommendations"])

DbSession = Annotated[Session, Depends(get_db)]
Providers = Annotated[ProviderFactory, Depends(get_provider_factory)]

_NOT_FOUND = {404: {"model": ErrorResponse, "description": "Recommendation not found"}}
_INVALID_OP = {400: {"model": ErrorResponse, "description": "INVALID_OPERATION (illegal transition)"}}


@router.post(
    "/generate",
    response_model=ListResponse[RecommendationRead],
    status_code=201,
    responses={
        404: {"model": ErrorResponse, "description": "Conversation not found"},
        409: {"model": ErrorResponse, "description": "SOURCE_NOT_READY"},
        422: {"model": ErrorResponse},
        429: {"model": ErrorResponse},
        502: {"model": ErrorResponse, "description": "Provider failure or AI_INVALID_RESPONSE"},
        503: {"model": ErrorResponse, "description": "AI_DISABLED / AI_PROVIDER_NOT_CONFIGURED"},
        504: {"model": ErrorResponse},
    },
)
def generate_recommendations(
    body: GenerateRequest, db: DbSession, providers: Providers
) -> ListResponse[RecommendationRead]:
    rows = service.generate(db, providers, body)
    return ListResponse[RecommendationRead](
        data=[RecommendationRead.model_validate(r) for r in rows],
        meta=PageMeta(limit=len(rows) or 1, offset=0, total=len(rows)),
    )


@router.get("", response_model=ListResponse[RecommendationRead], responses={422: {"model": ErrorResponse}})
def list_recommendations(
    db: DbSession,
    status: RecommendationStatus | None = None,
    kind: RecommendationKind | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ListResponse[RecommendationRead]:
    items, total = service.list_recommendations(
        db,
        status=status.value if status else None,
        kind=kind.value if kind else None,
        limit=limit,
        offset=offset,
    )
    return ListResponse[RecommendationRead](
        data=[RecommendationRead.model_validate(r) for r in items],
        meta=PageMeta(limit=limit, offset=offset, total=total),
    )


@router.get("/{recommendation_id}", response_model=DataResponse[RecommendationRead], responses=_NOT_FOUND)
def get_recommendation(recommendation_id: UUID, db: DbSession) -> DataResponse[RecommendationRead]:
    return DataResponse[RecommendationRead](
        data=RecommendationRead.model_validate(service.get_recommendation(db, recommendation_id))
    )


@router.post(
    "/{recommendation_id}/decision",
    response_model=DataResponse[RecommendationRead],
    responses={**_NOT_FOUND, **_INVALID_OP, 422: {"model": ErrorResponse}},
)
def decide_recommendation(
    recommendation_id: UUID, body: DecisionRequest, db: DbSession
) -> DataResponse[RecommendationRead]:
    return DataResponse[RecommendationRead](
        data=RecommendationRead.model_validate(service.decide(db, recommendation_id, body))
    )


@router.post(
    "/{recommendation_id}/complete",
    response_model=DataResponse[RecommendationRead],
    responses={**_NOT_FOUND, **_INVALID_OP},
)
def complete_recommendation(recommendation_id: UUID, db: DbSession) -> DataResponse[RecommendationRead]:
    return DataResponse[RecommendationRead](
        data=RecommendationRead.model_validate(service.complete(db, recommendation_id))
    )
