"""Shared response envelopes (docs/API.md §2)."""

from pydantic import BaseModel


class ErrorDetail(BaseModel):
    field: str
    issue: str


class ErrorPayload(BaseModel):
    code: str
    message: str
    details: list[ErrorDetail] | None = None


class ErrorResponse(BaseModel):
    error: ErrorPayload


class PageMeta(BaseModel):
    limit: int
    offset: int
    total: int


class DataResponse[T](BaseModel):
    data: T


class ListResponse[T](BaseModel):
    data: list[T]
    meta: PageMeta
