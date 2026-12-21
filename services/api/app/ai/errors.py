"""Normalized AI errors (docs/API.md, AI error codes).

Messages are fixed, client-safe text. Provider response bodies, headers and
keys are never copied into them.
"""

from app.core.errors import ApiError


class AiError(ApiError):
    """Base class for every AI-related failure."""


class AiDisabledError(AiError):
    status_code = 503
    code = "AI_DISABLED"

    def __init__(self) -> None:
        super().__init__(
            "External AI is disabled. Set KLISHTALASA_AI_ENABLED=true to enable it. "
            "Goals and Activity Monitor are unaffected."
        )


class ProviderNotConfiguredError(AiError):
    status_code = 503
    code = "AI_PROVIDER_NOT_CONFIGURED"

    def __init__(self, role: str, variable: str) -> None:
        super().__init__(f"The {role} AI provider is not configured. Set {variable}.")


class ProviderAuthError(AiError):
    status_code = 502
    code = "AI_PROVIDER_AUTH_FAILED"

    def __init__(self) -> None:
        super().__init__("The AI provider rejected the configured credentials.")


class ProviderRateLimitedError(AiError):
    status_code = 429
    code = "AI_RATE_LIMITED"

    def __init__(self, retry_after: float | None = None) -> None:
        super().__init__("The AI provider is rate limiting requests. Try again later.")
        self.retry_after = retry_after
        if retry_after is not None:
            self.headers = {"Retry-After": str(max(1, int(retry_after + 0.999)))}


class ProviderTimeoutError(AiError):
    status_code = 504
    code = "AI_PROVIDER_TIMEOUT"

    def __init__(self) -> None:
        super().__init__("The AI provider did not respond in time.")


class ProviderUnavailableError(AiError):
    status_code = 502
    code = "AI_PROVIDER_UNAVAILABLE"

    def __init__(self) -> None:
        super().__init__("The AI provider is currently unavailable.")


class ProviderInvalidResponseError(AiError):
    status_code = 502
    code = "AI_INVALID_RESPONSE"

    def __init__(self) -> None:
        super().__init__("The AI provider returned a response that could not be used.")


class ProviderRejectedInputError(AiError):
    """Provider refused an otherwise valid input (e.g. unreadable/blocked file)."""

    status_code = 502
    code = "AI_PROVIDER_REJECTED_INPUT"

    def __init__(self) -> None:
        super().__init__("The AI provider could not process this input.")
