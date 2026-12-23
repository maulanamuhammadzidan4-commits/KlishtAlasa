from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session

from app.core.errors import DomainValidationError
from app.core.extension_auth import ExtensionAuth
from app.db.session import get_db
from app.models.policy import PolicyStatus
from app.schemas.common import DataResponse, ErrorResponse, ListResponse, PageMeta
from app.schemas.policy import (
    ExtensionPolicySet,
    OverrideCreate,
    PolicyCreate,
    PolicyRead,
    PolicyTransition,
    PolicyUpdate,
)
from app.services import policies as service

DbSession = Annotated[Session, Depends(get_db)]


def require_json(request: Request) -> None:
    """Reject non-JSON content types so cross-origin writes always need a preflight."""
    media_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if media_type != "application/json":
        raise DomainValidationError(
            "The request is invalid.",
            [{"field": "content-type", "issue": "Content-Type must be application/json."}],
        )


JsonOnly = Depends(require_json)

_INVALID = {422: {"model": ErrorResponse, "description": "Validation failure"}}
_ITEM = {404: {"model": ErrorResponse, "description": "Policy not found"}, **_INVALID}
_CHANGE = {
    400: {"model": ErrorResponse, "description": "Transition not allowed"},
    409: {"model": ErrorResponse, "description": "Stale revision"},
    **_ITEM,
}

router = APIRouter(prefix="/policies", tags=["policies"])


def _reads(db: Session, rows: list) -> list[PolicyRead]:
    overrides = service.live_overrides(db, [row.id for row in rows])
    columns = [name for name in PolicyRead.model_fields if name != "active_overrides"]
    return [
        PolicyRead.model_validate(
            {
                **{name: getattr(row, name) for name in columns},
                "active_overrides": overrides[row.id],
            },
            from_attributes=True,
        )
        for row in rows
    ]


def _data(db: Session, row) -> DataResponse[PolicyRead]:
    return DataResponse[PolicyRead](data=_reads(db, [row])[0])


@router.get("", response_model=ListResponse[PolicyRead], responses=_INVALID)
def list_policies(
    db: DbSession,
    status: PolicyStatus | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ListResponse[PolicyRead]:
    items, total = service.list_policies(
        db, status=status.value if status else None, limit=limit, offset=offset
    )
    return ListResponse[PolicyRead](
        data=_reads(db, items),
        meta=PageMeta(limit=limit, offset=offset, total=total),
    )


@router.post(
    "",
    response_model=DataResponse[PolicyRead],
    status_code=201,
    dependencies=[JsonOnly],
    responses=_INVALID,
)
def create_policy(payload: PolicyCreate, db: DbSession) -> DataResponse[PolicyRead]:
    return _data(db, service.create_policy(db, payload))


@router.get("/{policy_id}", response_model=DataResponse[PolicyRead], responses=_ITEM)
def get_policy(policy_id: UUID, db: DbSession) -> DataResponse[PolicyRead]:
    return _data(db, service.get_policy(db, policy_id))


@router.patch(
    "/{policy_id}", response_model=DataResponse[PolicyRead], dependencies=[JsonOnly], responses=_CHANGE
)
def update_policy(policy_id: UUID, payload: PolicyUpdate, db: DbSession) -> DataResponse[PolicyRead]:
    return _data(db, service.update_policy(db, policy_id, payload))


def _add_transition(action: str) -> None:
    def endpoint(policy_id: UUID, payload: PolicyTransition, db: DbSession):
        return _data(db, service.transition_policy(db, policy_id, action, payload.revision))

    router.add_api_route(
        f"/{{policy_id}}/{action}",
        endpoint,
        methods=["POST"],
        name=f"{action}_policy",
        response_model=DataResponse[PolicyRead],
        dependencies=[JsonOnly],
        responses=_CHANGE,
    )


for _action in service.TRANSITIONS:
    _add_transition(_action)


@router.post(
    "/{policy_id}/overrides",
    response_model=DataResponse[PolicyRead],
    status_code=201,
    dependencies=[JsonOnly],
    responses=_CHANGE,
)
def create_override(
    policy_id: UUID, payload: OverrideCreate, db: DbSession
) -> DataResponse[PolicyRead]:
    return _data(db, service.create_override(db, policy_id, payload))


@router.post(
    "/{policy_id}/overrides/{override_id}/end",
    response_model=DataResponse[PolicyRead],
    dependencies=[JsonOnly],
    responses=_CHANGE,
)
def end_override(
    policy_id: UUID, override_id: UUID, payload: PolicyTransition, db: DbSession
) -> DataResponse[PolicyRead]:
    return _data(
        db, service.end_override(db, policy_id, override_id, payload.revision)
    )


extension_router = APIRouter(prefix="/extension", tags=["extension"])


@extension_router.get(
    "/policies",
    response_model=DataResponse[ExtensionPolicySet],
    dependencies=[ExtensionAuth],
    responses={
        401: {"model": ErrorResponse, "description": "Missing or invalid extension token"},
        403: {"model": ErrorResponse, "description": "Host or Origin not allowed"},
        503: {"model": ErrorResponse, "description": "Extension access not configured"},
    },
)
def extension_policies(db: DbSession, response: Response) -> DataResponse[ExtensionPolicySet]:
    response.headers["Cache-Control"] = "no-store"
    return DataResponse[ExtensionPolicySet](data=service.extension_policy_set(db))
