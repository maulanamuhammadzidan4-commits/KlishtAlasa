import json
from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.models.recommendation import RecommendationKind, RecommendationStatus

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Rationale = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]

MAX_PAYLOAD_BYTES = 4000
# `policy` is never produced by the AI in the MVP (no policy engine exists).
GeneratedKind = Literal["goal", "schedule", "study", "general"]


def _check_payload(value: dict[str, Any] | None) -> dict[str, Any] | None:
    if value is not None and len(json.dumps(value, ensure_ascii=False)) > MAX_PAYLOAD_BYTES:
        raise ValueError(f"payload must be at most {MAX_PAYLOAD_BYTES} characters of JSON")
    return value


class RecommendationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    kind: RecommendationKind
    title: str
    rationale: str
    payload: dict[str, Any] | None
    status: RecommendationStatus
    evidence: dict[str, Any] | None
    conversation_id: UUID | None
    model: str | None
    created_at: datetime
    decided_at: datetime | None
    completed_at: datetime | None


class GeneratedRecommendation(BaseModel):
    """Strict shape for ONE item of model output. Anything else is rejected."""

    model_config = ConfigDict(extra="forbid")

    kind: GeneratedKind
    title: Title
    rationale: Rationale
    payload: dict[str, Any] | None = None

    _payload = field_validator("payload")(_check_payload)


class GeneratedBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    recommendations: list[GeneratedRecommendation] = Field(max_length=5)


class GenerateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    conversation_id: UUID | None = None
    focus: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)] | None = None
    activity_days: Annotated[int, Field(strict=True, ge=1, le=30)] = 7
    activity_domain_limit: Annotated[int, Field(strict=True, ge=0, le=10)] = 5
    include_goals: bool = True
    source_ids: list[UUID] = Field(default_factory=list, max_length=10)

    @field_validator("source_ids")
    @classmethod
    def _unique(cls, value: list[UUID]) -> list[UUID]:
        return list(dict.fromkeys(value))


class DecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["accepted", "edited", "rejected"]
    title: Title | None = None
    rationale: Rationale | None = None
    edited_payload: dict[str, Any] | None = None

    _payload = field_validator("edited_payload")(_check_payload)

    @model_validator(mode="after")
    def _edits_match_decision(self) -> "DecisionRequest":
        has_edit = any(v is not None for v in (self.title, self.rationale, self.edited_payload))
        if self.decision == "edited" and not has_edit:
            raise ValueError("'edited' requires at least one of title, rationale, edited_payload")
        if self.decision != "edited" and has_edit:
            raise ValueError("edits are only allowed with decision 'edited'")
        return self
