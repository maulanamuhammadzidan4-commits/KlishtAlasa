from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class ConversationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Title | None = None


class ConversationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str | None
    created_at: datetime
    updated_at: datetime


class MessageCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8000)]
    # Sources are used ONLY when listed here. Empty = no document retrieval.
    source_ids: list[UUID] = Field(default_factory=list, max_length=10)
    include_goals: bool = True
    # None (default) = activity data is NOT sent to the provider.
    activity_days: Annotated[int, Field(strict=True, ge=1, le=30)] | None = None
    activity_domain_limit: Annotated[int, Field(strict=True, ge=0, le=10)] = 5

    @field_validator("source_ids")
    @classmethod
    def _unique(cls, value: list[UUID]) -> list[UUID]:
        return list(dict.fromkeys(value))


class Citation(BaseModel):
    label: str
    source_id: str
    source_title: str
    chunk_id: str
    locator: str | None


class ContextUsed(BaseModel):
    goals: int
    activity_days: int | None
    source_chunks: int


class UsageRead(BaseModel):
    prompt_tokens: int | None
    completion_tokens: int | None
    total_tokens: int | None
    reported_by: Literal["provider"]


class MessageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    seq: int
    role: Literal["user", "assistant"]
    content: str
    created_at: datetime
    grounding: Literal["documents", "general"] | None = None
    citations: list[Citation] | None = None
    context_used: ContextUsed | None = None
    model: str | None = None
    usage: UsageRead | None = None


class SendMessageResult(BaseModel):
    user_message: MessageRead
    assistant_message: MessageRead
