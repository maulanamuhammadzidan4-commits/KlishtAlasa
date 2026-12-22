from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.ai.factory import ProviderFactory, get_provider_factory
from app.db.session import get_db
from app.schemas.common import DataResponse, ErrorResponse, ListResponse, PageMeta
from app.schemas.conversation import (
    ConversationCreate,
    ConversationRead,
    MessageCreate,
    MessageRead,
    SendMessageResult,
)
from app.services import conversations as service

router = APIRouter(prefix="/conversations", tags=["conversations"])

DbSession = Annotated[Session, Depends(get_db)]
Providers = Annotated[ProviderFactory, Depends(get_provider_factory)]

_NOT_FOUND = {404: {"model": ErrorResponse, "description": "Conversation not found"}}
_AI_ERRORS = {
    409: {"model": ErrorResponse, "description": "SOURCE_NOT_READY or concurrent write"},
    422: {"model": ErrorResponse},
    429: {"model": ErrorResponse, "description": "AI_RATE_LIMITED"},
    502: {"model": ErrorResponse, "description": "AI provider failure"},
    503: {"model": ErrorResponse, "description": "AI_DISABLED / AI_PROVIDER_NOT_CONFIGURED"},
    504: {"model": ErrorResponse, "description": "AI_PROVIDER_TIMEOUT"},
}


@router.post("", response_model=DataResponse[ConversationRead], status_code=201)
def create_conversation(body: ConversationCreate, db: DbSession) -> DataResponse[ConversationRead]:
    return DataResponse[ConversationRead](
        data=ConversationRead.model_validate(service.create_conversation(db, body.title))
    )


@router.get("", response_model=ListResponse[ConversationRead])
def list_conversations(
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ListResponse[ConversationRead]:
    items, total = service.list_conversations(db, limit, offset)
    return ListResponse[ConversationRead](
        data=[ConversationRead.model_validate(c) for c in items],
        meta=PageMeta(limit=limit, offset=offset, total=total),
    )


@router.get("/{conversation_id}", response_model=DataResponse[ConversationRead], responses=_NOT_FOUND)
def get_conversation(conversation_id: UUID, db: DbSession) -> DataResponse[ConversationRead]:
    return DataResponse[ConversationRead](
        data=ConversationRead.model_validate(service.get_conversation(db, conversation_id))
    )


@router.get(
    "/{conversation_id}/messages", response_model=ListResponse[MessageRead], responses=_NOT_FOUND
)
def list_messages(
    conversation_id: UUID,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ListResponse[MessageRead]:
    items, total = service.list_messages(db, conversation_id, limit, offset)
    return ListResponse[MessageRead](
        data=[MessageRead.model_validate(m) for m in items],
        meta=PageMeta(limit=limit, offset=offset, total=total),
    )


@router.post(
    "/{conversation_id}/messages",
    response_model=DataResponse[SendMessageResult],
    status_code=201,
    responses={**_NOT_FOUND, **_AI_ERRORS},
)
def send_message(
    conversation_id: UUID, body: MessageCreate, db: DbSession, providers: Providers
) -> DataResponse[SendMessageResult]:
    user_msg, assistant_msg = service.send_message(db, providers, conversation_id, body)
    return DataResponse[SendMessageResult](
        data=SendMessageResult(
            user_message=MessageRead.model_validate(user_msg),
            assistant_message=MessageRead.model_validate(assistant_msg),
        )
    )
