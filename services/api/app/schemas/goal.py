"""Goal request/response schemas (never expose ORM models directly)."""

from datetime import date, datetime
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from app.models.goal import GoalCategory, GoalStatus

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
# strict: rejects booleans and numeric strings; JSON clients must send 1, 2 or 3.
Priority = Annotated[int, Field(strict=True, ge=1, le=3)]


class GoalCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", use_enum_values=True)

    title: Title
    description: Description | None = None
    category: GoalCategory
    parent_goal_id: UUID | None = None
    priority: Priority = 2
    target_date: date | None = None


class GoalUpdate(BaseModel):
    """PATCH body. Omitted fields are unchanged; nullable fields accept null to clear."""

    model_config = ConfigDict(extra="forbid", use_enum_values=True)

    title: Title | None = None
    description: Description | None = None
    category: GoalCategory | None = None
    parent_goal_id: UUID | None = None
    priority: Priority | None = None
    status: GoalStatus | None = None
    target_date: date | None = None

    @model_validator(mode="after")
    def _validate_patch(self) -> "GoalUpdate":
        provided = self.model_fields_set
        if not provided:
            raise ValueError("At least one field must be provided.")
        for name in ("title", "category", "priority", "status"):
            if name in provided and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null.")
        return self


class GoalRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    description: str | None
    category: GoalCategory
    parent_goal_id: UUID | None
    priority: int
    status: GoalStatus
    target_date: date | None
    created_at: datetime
    updated_at: datetime
