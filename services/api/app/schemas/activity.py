"""Activity request/response schemas (never expose ORM models directly).

No schema here has a field for URL, query string, page title or content.
"""

import re
from datetime import datetime
from typing import Annotated, Any
from uuid import UUID

import idna
from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

from app.models.activity import ActivityCategory, ActivitySource, ClassificationSource

MAX_BATCH_EVENTS = 100
MAX_EVENT_SECONDS = 24 * 60 * 60  # sanity bound for one foreground session

_BROWSER_RE = re.compile(r"^[a-z][a-z0-9-]{1,31}$")
_LABEL_RE = re.compile(r"^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")


def normalize_domain(value: Any) -> str:
    """Normalize and validate a bare hostname (no scheme, port, path, query, userinfo).

    Lowercases, strips one trailing dot, converts IDN to punycode. Requires at
    least two labels and rejects IP literals, so only real domain names are kept.
    """
    if not isinstance(value, str):
        raise ValueError("Domain must be a string.")
    domain = value.strip().lower().removesuffix(".")
    if not domain:
        raise ValueError("Domain must not be empty.")
    if any(token in domain for token in ("://", "/", "?", "#", "@", "*", ":")):
        raise ValueError(
            "Domain must be a bare hostname (e.g. example.org) with no scheme, port, path or query."
        )
    if any(character.isspace() for character in domain):
        raise ValueError(
            "Domain must be a bare hostname (e.g. example.org) with no scheme, port, path or query."
        )
    if not domain.isascii():
        try:
            domain = idna.encode(
                domain,
                uts46=True,
                std3_rules=True,
                transitional=False,
            ).decode("ascii")
        except (idna.IDNAError, UnicodeError):
            raise ValueError("Domain is not a valid internationalized domain name.") from None
    if len(domain) > 253:
        raise ValueError("Domain is too long (max 253 characters).")
    labels = domain.split(".")
    if len(labels) < 2 or not all(_LABEL_RE.fullmatch(label) for label in labels):
        raise ValueError(
            "Domain must be a bare hostname (e.g. example.org) with no scheme, port, path or query."
        )
    if labels[-1].isdigit():
        raise ValueError("IP addresses are not accepted; provide a domain name.")
    return domain


Domain = Annotated[str, Field(max_length=300)]


class ActivityEventIn(BaseModel):
    """One completed foreground browser-domain interval from the extension.

    ``duration_seconds`` is intentionally not accepted: the backend computes it.
    """

    model_config = ConfigDict(extra="forbid")

    event_id: UUID
    browser: str
    domain: Domain
    started_at: AwareDatetime
    ended_at: AwareDatetime

    @field_validator("started_at", "ended_at", mode="before")
    @classmethod
    def _timestamps_are_strings(cls, value: Any) -> Any:
        if not isinstance(value, str):
            raise ValueError("Timestamp must be an ISO-8601 string with a timezone offset.")
        return value

    @field_validator("browser")
    @classmethod
    def _validate_browser(cls, value: str) -> str:
        value = value.strip().lower()
        if not _BROWSER_RE.fullmatch(value):
            raise ValueError("Browser must be a short identifier such as 'firefox' or 'chrome'.")
        return value

    @field_validator("domain")
    @classmethod
    def _validate_domain(cls, value: str) -> str:
        return normalize_domain(value)

    @model_validator(mode="after")
    def _validate_interval(self) -> "ActivityEventIn":
        seconds = (self.ended_at - self.started_at).total_seconds()
        if seconds <= 0:
            raise ValueError("ended_at must be after started_at.")
        if seconds > MAX_EVENT_SECONDS:
            raise ValueError("Interval is longer than 24 hours; split it into shorter sessions.")
        return self


class ActivityBatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    events: Annotated[list[ActivityEventIn], Field(min_length=1, max_length=MAX_BATCH_EVENTS)]


class IngestResult(BaseModel):
    received: int
    accepted: int
    duplicates: int


class ActivityRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    event_id: UUID
    source: ActivitySource
    browser: str
    domain: str
    started_at: datetime
    ended_at: datetime
    duration_seconds: int
    category: ActivityCategory
    classification_source: ClassificationSource
    created_at: datetime


class ClassificationUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", use_enum_values=True)

    category: ActivityCategory


class SummaryPeriod(BaseModel):
    start_at: datetime
    end_at: datetime


class CategoryTotal(BaseModel):
    category: ActivityCategory
    duration_seconds: int
    event_count: int


class DomainTotal(BaseModel):
    domain: str
    duration_seconds: int
    event_count: int


class ActivitySummary(BaseModel):
    """Observed browser foreground time. Not a measure of attention or effective study."""

    period: SummaryPeriod
    total_observed_duration_seconds: int
    event_count: int
    by_category: list[CategoryTotal]
    by_domain: list[DomainTotal]
    domain_count: int


class DomainOverrideUpsert(BaseModel):
    """PUT body. The domain comes from the path (normalized server-side)."""

    model_config = ConfigDict(extra="forbid", use_enum_values=True)

    category: ActivityCategory


class DomainOverrideRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    domain: str
    category: ActivityCategory
    created_at: datetime
    updated_at: datetime


class DomainOverrideApplied(DomainOverrideRead):
    """PUT response: the override plus how many stored activities were re-classified."""

    affected_activities: int


class DomainOverrideRemoved(BaseModel):
    """DELETE response: how many stored activities fell back to the rule result / unclassified."""

    domain: str
    affected_activities: int
