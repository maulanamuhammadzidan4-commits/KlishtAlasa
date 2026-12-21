"""Provider-neutral interfaces and shared HTTP plumbing.

Business logic depends only on ``ChatProvider`` / ``DocumentProvider``.
"""

import logging
import time
from dataclasses import dataclass, field
from typing import Any, Protocol

import httpx

from app.ai.errors import (
    ProviderAuthError,
    ProviderInvalidResponseError,
    ProviderRateLimitedError,
    ProviderRejectedInputError,
    ProviderTimeoutError,
    ProviderUnavailableError,
)

logger = logging.getLogger(__name__)

# httpx logs full request URLs at INFO; keep it quiet so nothing sensitive leaks.
logging.getLogger("httpx").setLevel(logging.WARNING)

MAX_RETRY_AFTER_SECONDS = 5.0


@dataclass(frozen=True)
class ChatMessage:
    role: str  # "system" | "user" | "assistant"
    content: str


@dataclass(frozen=True)
class Usage:
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    total_tokens: int | None = None

    def is_reported(self) -> bool:
        return any(v is not None for v in (self.prompt_tokens, self.completion_tokens, self.total_tokens))


@dataclass(frozen=True)
class ChatResult:
    text: str
    model: str
    usage: Usage = field(default_factory=Usage)


@dataclass(frozen=True)
class ExtractedSection:
    text: str
    page: int | None = None  # only when the provider reported it


@dataclass(frozen=True)
class ExtractionResult:
    sections: list[ExtractedSection]
    summary: str | None = None
    page_count: int | None = None
    model: str = ""
    usage: Usage = field(default_factory=Usage)


class ChatProvider(Protocol):
    def complete(self, messages: list[ChatMessage], *, json_mode: bool = False) -> ChatResult: ...


class DocumentProvider(Protocol):
    def extract(self, data: bytes, media_type: str) -> ExtractionResult: ...


def _retry_after(response: httpx.Response) -> float | None:
    raw = response.headers.get("retry-after")
    if raw is None:
        return None
    try:
        return max(0.0, float(raw))
    except ValueError:
        return None


def post_json(
    client: httpx.Client,
    url: str,
    *,
    headers: dict[str, str],
    body: dict[str, Any],
    timeout: float,
    max_retries: int,
    sleep=time.sleep,
) -> dict[str, Any]:
    """POST JSON with bounded retries; map every failure to a normalized error.

    Retries only timeouts, network errors, 5xx and 429 (honouring Retry-After
    only up to ``MAX_RETRY_AFTER_SECONDS``; a longer wait is surfaced instead).
    """
    attempt = 0
    while True:
        error: Exception
        retry_wait: float | None = None
        try:
            response = client.post(url, headers=headers, json=body, timeout=timeout)
        except httpx.TimeoutException:
            error = ProviderTimeoutError()
        except httpx.HTTPError:
            error = ProviderUnavailableError()
        else:
            status = response.status_code
            if status < 300:
                try:
                    payload = response.json()
                except ValueError:
                    raise ProviderInvalidResponseError() from None
                if not isinstance(payload, dict):
                    raise ProviderInvalidResponseError()
                return payload
            if status in (401, 403):
                raise ProviderAuthError()
            if status in (400, 404, 413, 415, 422):
                raise ProviderRejectedInputError()
            if status == 429:
                retry_wait = _retry_after(response)
                error = ProviderRateLimitedError(retry_wait)
                if retry_wait is not None and retry_wait > MAX_RETRY_AFTER_SECONDS:
                    raise error
            elif status >= 500:
                error = ProviderUnavailableError()
            else:
                raise ProviderUnavailableError()

        if attempt >= max_retries:
            raise error
        wait = retry_wait if retry_wait is not None else min(0.5 * (2**attempt), 4.0)
        attempt += 1
        logger.info("AI request retry %d after transient failure (%s)", attempt, type(error).__name__)
        sleep(wait)
