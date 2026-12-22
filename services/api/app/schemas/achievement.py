"""Achievement request/response schemas (docs/API.md: Achievements).

Time-relative rules live here (application layer), never in database CHECKs.
"""

from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationInfo,
    field_validator,
    model_validator,
)

from app.models.goal import GoalCategory

MAX_NUMBER = 1_000_000_000.0
FUTURE_SKEW = timedelta(minutes=5)
EARLIEST = datetime(2000, 1, 1, tzinfo=UTC)

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Unit = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=30)]


def _blank_to_none(value: str | None) -> str | None:
    return value or None


Description = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=2000), AfterValidator(_blank_to_none)
]
# strict: JSON numbers only (no "20", no true/false); finite and bounded.
Positive = Annotated[float, Field(strict=True, gt=0, le=MAX_NUMBER, allow_inf_nan=False)]
NonNegative = Annotated[float, Field(strict=True, ge=0, le=MAX_NUMBER, allow_inf_nan=False)]


def _check_achieved_at(value: datetime, info: ValidationInfo) -> datetime:
    value = value.astimezone(UTC)
    # PATCH re-validation of an unchanged achieved_at passes check_time=False.
    if info.context is None or info.context.get("check_time", True):
        if value > datetime.now(UTC) + FUTURE_SKEW:
            raise ValueError("achieved_at must not be in the future.")
        if value < EARLIEST:
            raise ValueError("achieved_at must not be before 2000-01-01.")
    return value


class AchievementCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", use_enum_values=True)

    category: GoalCategory
    title: Title
    achieved_at: AwareDatetime
    description: Description | None = None
    goal_id: UUID | None = None
    quantity: Positive | None = None
    unit: Unit | None = Field(default=None, validate_default=True)
    score: NonNegative | None = None
    score_max: Positive | None = Field(default=None, validate_default=True)

    @field_validator("achieved_at")
    @classmethod
    def _achieved_at(cls, value: datetime, info: ValidationInfo) -> datetime:
        return _check_achieved_at(value, info)

    @field_validator("unit")
    @classmethod
    def _unit_pairs_with_quantity(cls, value: str | None, info: ValidationInfo) -> str | None:
        if "quantity" not in info.data:  # quantity itself invalid: already reported
            return value
        quantity = info.data["quantity"]
        if quantity is not None and value is None:
            raise ValueError("unit is required when quantity is given.")
        if quantity is None and value is not None:
            raise ValueError("quantity is required when unit is given.")
        return value

    @field_validator("score_max")
    @classmethod
    def _score_pairs_with_max(cls, value: float | None, info: ValidationInfo) -> float | None:
        if "score" not in info.data:
            return value
        score = info.data["score"]
        if score is not None and value is None:
            raise ValueError("score_max is required when score is given.")
        if score is None and value is not None:
            raise ValueError("score is required when score_max is given.")
        if score is not None and value is not None and score > value:
            raise ValueError("score must not exceed score_max.")
        return value


class AchievementUpdate(BaseModel):
    """PATCH body. Omitted = unchanged; explicit null clears nullable fields.

    Cross-field rules are checked by the service on the merged record.
    """

    model_config = ConfigDict(extra="forbid", use_enum_values=True)

    category: GoalCategory | None = None
    title: Title | None = None
    achieved_at: AwareDatetime | None = None
    description: Description | None = None
    goal_id: UUID | None = None
    quantity: Positive | None = None
    unit: Unit | None = None
    score: NonNegative | None = None
    score_max: Positive | None = None

    @model_validator(mode="after")
    def _validate_patch(self) -> "AchievementUpdate":
        provided = self.model_fields_set
        if not provided:
            raise ValueError("At least one field must be provided.")
        for name in ("category", "title", "achieved_at"):
            if name in provided and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null.")
        return self


class AchievementRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    goal_id: UUID | None
    category: GoalCategory
    title: str
    description: str | None
    quantity: float | None
    unit: str | None
    score: float | None
    score_max: float | None
    achieved_at: datetime
    created_at: datetime
    updated_at: datetime


# ---- Summary ----

SummaryBucket = Literal["none", "day", "week", "month"]


class SummaryPeriod(BaseModel):
    start_at: datetime
    end_at: datetime


class SummaryFilters(BaseModel):
    category: GoalCategory | None
    goal_id: UUID | None


class QuantityTotal(BaseModel):
    unit: str
    total: float
    entries: int


class ScoreTotals(BaseModel):
    entries: int
    total_score: float
    total_score_max: float
    score_ratio: float


class CategorySummary(BaseModel):
    category: GoalCategory
    achievements: int
    quantities: list[QuantityTotal]
    scores: ScoreTotals | None


class BucketCount(BaseModel):
    start_date: str
    achievements: int


class AchievementSummary(BaseModel):
    basis: Literal["manual_achievements"] = "manual_achievements"
    note: str
    period: SummaryPeriod
    filters: SummaryFilters
    timezone: str
    bucket: SummaryBucket
    total_achievements: int
    by_category: list[CategorySummary]
    buckets: list[BucketCount] | None
