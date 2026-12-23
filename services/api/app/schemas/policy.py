"""Policy request/response schemas."""

from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictInt, StringConstraints, field_validator

from app.models.policy import PolicyCreator, PolicyRuleType, PolicyStatus
from app.schemas.activity import normalize_domain

MAX_DOMAINS = 100

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Revision = Annotated[StrictInt, Field(ge=1)]


def _blank_to_none(value: str | None) -> str | None:
    return value.strip() or None if value is not None else None


class BlockDomainsConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    domains: list[str] = Field(min_length=1, max_length=MAX_DOMAINS)

    @field_validator("domains")
    @classmethod
    def _normalize(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(normalize_domain(item) for item in value))


class PolicyCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Name
    description: str | None = Field(default=None, max_length=2000)
    rule_type: PolicyRuleType
    rule_config: BlockDomainsConfig

    _description = field_validator("description")(_blank_to_none)


class PolicyUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: Revision
    # Omitted = unchanged. Explicit null is rejected for all but description.
    name: Name = None  # type: ignore[assignment]
    description: str | None = Field(default=None, max_length=2000)
    rule_type: PolicyRuleType = None  # type: ignore[assignment]
    rule_config: BlockDomainsConfig = None  # type: ignore[assignment]

    _description = field_validator("description")(_blank_to_none)


class PolicyTransition(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: Revision


class PolicyRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    description: str | None
    status: PolicyStatus
    rule_type: PolicyRuleType
    rule_config: BlockDomainsConfig
    rule_config_version: int
    created_by: PolicyCreator
    revision: int
    approved_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ExtensionPolicy(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    revision: int
    rule_type: PolicyRuleType
    rule_config_version: int
    rule_config: BlockDomainsConfig


class ExtensionPolicySet(BaseModel):
    generated_at: datetime
    snapshot: str
    policies: list[ExtensionPolicy]
    blocked_domains: list[str]
