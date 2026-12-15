from typing import Literal

from pydantic import BaseModel


class HealthStatus(BaseModel):
    status: Literal["ok"]
    service: str
    version: str


class HealthResponse(BaseModel):
    """Success envelope per docs/API.md: ``{"data": {...}}``."""

    data: HealthStatus
