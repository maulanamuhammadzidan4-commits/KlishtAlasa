"""Builds provider adapters from settings.

Isolation rules enforced here:
* nothing is built when AI is disabled;
* the chat role only ever receives the Groq key, the document role only the
  Gemini key; neither falls back to the other.
"""

from typing import Annotated

import httpx
from fastapi import Depends

from app.ai.base import ChatProvider, DocumentProvider
from app.ai.errors import AiDisabledError, ProviderNotConfiguredError
from app.ai.gemini import GeminiDocumentProvider
from app.ai.groq import GroqChatProvider
from app.core.config import Settings, get_settings


class ProviderFactory:
    def __init__(self, settings: Settings, *, http_client: httpx.Client | None = None) -> None:
        self._settings = settings
        self._client = http_client

    def chat(self) -> ChatProvider:
        s = self._settings
        if not s.ai_enabled:
            raise AiDisabledError()
        if s.groq_api_key is None:
            raise ProviderNotConfiguredError("chat", "GROQ_API_KEY")
        return GroqChatProvider(
            s.groq_api_key,
            s.groq_model,
            timeout=s.ai_timeout_seconds,
            max_retries=s.ai_max_retries,
            client=self._client,
        )

    def document(self) -> DocumentProvider:
        s = self._settings
        if not s.ai_enabled:
            raise AiDisabledError()
        if s.gemini_api_key is None:
            raise ProviderNotConfiguredError("document", "GEMINI_API_KEY")
        return GeminiDocumentProvider(
            s.gemini_api_key,
            s.gemini_model,
            timeout=s.ai_timeout_seconds,
            max_retries=s.ai_max_retries,
            client=self._client,
        )


def get_provider_factory(settings: Annotated[Settings, Depends(get_settings)]) -> ProviderFactory:
    """FastAPI dependency. Tests override it with a factory using mocked adapters."""
    return ProviderFactory(settings)
