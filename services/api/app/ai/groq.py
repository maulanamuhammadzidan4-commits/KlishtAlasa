"""Groq adapter (OpenAI-compatible Chat Completions). Chat role only."""

import httpx
from pydantic import SecretStr

from app.ai.base import ChatMessage, ChatResult, Usage, post_json
from app.ai.errors import ProviderInvalidResponseError

GROQ_BASE_URL = "https://api.groq.com/openai/v1"  # fixed: no user-supplied URL (SSRF)
MAX_COMPLETION_TOKENS = 4096


class GroqChatProvider:
    def __init__(
        self,
        api_key: SecretStr,
        model: str,
        *,
        timeout: float = 60.0,
        max_retries: int = 2,
        client: httpx.Client | None = None,
        sleep=None,
    ) -> None:
        self._api_key = api_key
        self._model = model
        self._timeout = timeout
        self._max_retries = max_retries
        self._client = client or httpx.Client()
        self._sleep = sleep

    def __repr__(self) -> str:  # never reveal the key
        return f"GroqChatProvider(model={self._model!r})"

    def complete(self, messages: list[ChatMessage], *, json_mode: bool = False) -> ChatResult:
        body: dict = {
            "model": self._model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "max_completion_tokens": MAX_COMPLETION_TOKENS,
        }
        if json_mode:
            body["response_format"] = {"type": "json_object"}
        kwargs = {"sleep": self._sleep} if self._sleep else {}
        payload = post_json(
            self._client,
            f"{GROQ_BASE_URL}/chat/completions",
            headers={"Authorization": f"Bearer {self._api_key.get_secret_value()}"},
            body=body,
            timeout=self._timeout,
            max_retries=self._max_retries,
            **kwargs,
        )
        try:
            text = payload["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError):
            raise ProviderInvalidResponseError() from None
        if not isinstance(text, str) or not text.strip():
            raise ProviderInvalidResponseError()
        raw = payload.get("usage") if isinstance(payload.get("usage"), dict) else {}
        usage = Usage(
            prompt_tokens=_int(raw.get("prompt_tokens")),
            completion_tokens=_int(raw.get("completion_tokens")),
            total_tokens=_int(raw.get("total_tokens")),
        )
        return ChatResult(text=text.strip(), model=self._model, usage=usage)


def _int(value) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else None
