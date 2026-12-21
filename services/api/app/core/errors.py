"""Consistent error envelope (docs/API.md §2).

    {"error": {"code": "...", "message": "...", "details": [{"field", "issue"}]}}

Client-facing errors never contain stack traces, paths, or database internals.
"""

import logging
from http import HTTPStatus

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger(__name__)

VALIDATION_MESSAGE = "The request is invalid."

_HTTP_CODES = {
    400: "INVALID_OPERATION",
    401: "UNAUTHENTICATED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    409: "CONFLICT",
    413: "PAYLOAD_TOO_LARGE",
    422: "VALIDATION_ERROR",
    429: "RATE_LIMITED",
}


class ApiError(Exception):
    status_code = 500
    code = "INTERNAL_ERROR"
    headers: dict[str, str] | None = None

    def __init__(self, message: str, details: list[dict[str, str]] | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details


class NotFoundError(ApiError):
    status_code = 404
    code = "NOT_FOUND"


class DomainValidationError(ApiError):
    """Request is well-formed but references/values are invalid (422)."""

    status_code = 422
    code = "VALIDATION_ERROR"


class InvalidOperationError(ApiError):
    """Valid request that violates a domain rule (400)."""

    status_code = 400
    code = "INVALID_OPERATION"


class ConflictError(ApiError):
    status_code = 409
    code = "CONFLICT"


def error_body(code: str, message: str, details: list[dict[str, str]] | None = None) -> dict:
    payload: dict = {"code": code, "message": message}
    if details is not None:
        payload["details"] = details
    return {"error": payload}


def _validation_details(exc: RequestValidationError) -> list[dict[str, str]]:
    details: list[dict[str, str]] = []
    for err in exc.errors():
        if err.get("type") == "json_invalid":
            details.append({"field": "body", "issue": "Request body is not valid JSON."})
            continue
        loc = [str(p) for p in err.get("loc", ()) if p not in ("body", "query", "path", "header")]
        issue = str(err.get("msg", "Invalid value.")).removeprefix("Value error, ")
        details.append({"field": ".".join(loc) or "body", "issue": issue})
    return details


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(exc.code, exc.message, exc.details),
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content=error_body("VALIDATION_ERROR", VALIDATION_MESSAGE, _validation_details(exc)),
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = _HTTP_CODES.get(exc.status_code, f"HTTP_{exc.status_code}")
        if exc.status_code == 404:
            message = "The requested resource was not found."
        else:
            try:
                message = HTTPStatus(exc.status_code).phrase
            except ValueError:
                message = "Request failed."
        return JSONResponse(
            status_code=exc.status_code,
            content=error_body(code, message),
            headers=exc.headers,
        )

    @app.exception_handler(Exception)
    async def _unhandled(_: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error", exc_info=exc)
        return JSONResponse(
            status_code=500,
            content=error_body("INTERNAL_ERROR", "An unexpected error occurred."),
        )


class ServiceUnavailableError(ApiError):
    status_code = 503
    code = "SERVICE_UNAVAILABLE"
