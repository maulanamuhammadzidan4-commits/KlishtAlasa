"""Provider adapters, configuration and key isolation (no real network)."""

import json

import httpx
import pytest
from pydantic import SecretStr

from app.ai.base import ChatMessage
from app.ai.errors import (
    AiDisabledError,
    ProviderAuthError,
    ProviderInvalidResponseError,
    ProviderNotConfiguredError,
    ProviderRateLimitedError,
    ProviderRejectedInputError,
    ProviderTimeoutError,
    ProviderUnavailableError,
)
from app.ai.factory import ProviderFactory
from app.ai.gemini import GeminiDocumentProvider
from app.ai.groq import GroqChatProvider
from app.core.config import Settings

GROQ_KEY = "groq-secret-AAAA"
GEMINI_KEY = "gemini-secret-BBBB"


def settings(**kw) -> Settings:
    return Settings(_env_file=None, **kw)


def client_for(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


def groq_ok(request: httpx.Request) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "choices": [{"message": {"content": " hello "}}],
            "usage": {"prompt_tokens": 3, "completion_tokens": 2, "total_tokens": 5},
        },
    )


def test_defaults_ai_disabled_and_models():
    s = settings()
    assert s.ai_enabled is False
    assert s.groq_model == "openai/gpt-oss-120b"
    assert s.gemini_model == "gemini-3.8-flash"


def test_disabled_never_builds_a_provider():
    f = ProviderFactory(settings(groq_api_key=GROQ_KEY, gemini_api_key=GEMINI_KEY))
    with pytest.raises(AiDisabledError):
        f.chat()
    with pytest.raises(AiDisabledError):
        f.document()


def test_missing_document_provider_configuration():
    f = ProviderFactory(settings(ai_enabled=True, groq_api_key=GROQ_KEY))
    with pytest.raises(ProviderNotConfiguredError) as exc:
        f.document()
    assert "GEMINI_API_KEY" in exc.value.message
    assert GROQ_KEY not in exc.value.message


def test_missing_conversation_provider_configuration_has_no_gemini_fallback():
    # Only the document key exists: chat must NOT silently use it.
    f = ProviderFactory(settings(ai_enabled=True, gemini_api_key=GEMINI_KEY))
    with pytest.raises(ProviderNotConfiguredError) as exc:
        f.chat()
    assert "GROQ_API_KEY" in exc.value.message
    assert GEMINI_KEY not in exc.value.message


def test_blank_key_counts_as_unset():
    f = ProviderFactory(settings(ai_enabled=True, groq_api_key="   "))
    with pytest.raises(ProviderNotConfiguredError):
        f.chat()


def test_api_key_isolation_between_providers():
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if "groq.com" in request.url.host:
            return groq_ok(request)
        body = {"candidates": [{"content": {"parts": [{"text": '{"sections": []}'}]}}]}
        return httpx.Response(200, json=body)

    f = ProviderFactory(
        settings(ai_enabled=True, groq_api_key=GROQ_KEY, gemini_api_key=GEMINI_KEY),
        http_client=client_for(handler),
    )
    f.chat().complete([ChatMessage("user", "hi")])
    f.document().extract(b"%PDF-1.4", "application/pdf")

    groq_req, gemini_req = seen
    assert groq_req.url.host == "api.groq.com"
    assert gemini_req.url.host == "generativelanguage.googleapis.com"
    assert GROQ_KEY in groq_req.headers["authorization"]
    assert GEMINI_KEY not in json.dumps(dict(groq_req.headers)) + groq_req.content.decode()
    assert gemini_req.headers["x-goog-api-key"] == GEMINI_KEY
    assert GROQ_KEY not in json.dumps(dict(gemini_req.headers)) + gemini_req.content.decode()
    assert GEMINI_KEY not in str(gemini_req.url)  # key never in the URL


def test_repr_does_not_leak_key():
    p = GroqChatProvider(SecretStr(GROQ_KEY), "m", client=client_for(groq_ok))
    assert GROQ_KEY not in repr(p)
    assert GROQ_KEY not in repr(settings(groq_api_key=GROQ_KEY))


def test_groq_success_and_usage():
    p = GroqChatProvider(SecretStr(GROQ_KEY), "m", client=client_for(groq_ok))
    result = p.complete([ChatMessage("user", "hi")])
    assert result.text == "hello"
    assert result.usage.total_tokens == 5 and result.usage.is_reported()


def test_groq_json_mode_and_model_in_body():
    captured = {}

    def handler(request):
        captured.update(json.loads(request.content))
        return groq_ok(request)

    GroqChatProvider(SecretStr(GROQ_KEY), "custom/model", client=client_for(handler)).complete(
        [ChatMessage("user", "x")], json_mode=True
    )
    assert captured["model"] == "custom/model"
    assert captured["response_format"] == {"type": "json_object"}


@pytest.mark.parametrize(
    "status,exc",
    [
        (401, ProviderAuthError),
        (403, ProviderAuthError),
        (400, ProviderRejectedInputError),
        (500, ProviderUnavailableError),
        (503, ProviderUnavailableError),
    ],
)
def test_status_mapping(status, exc):
    p = GroqChatProvider(
        SecretStr(GROQ_KEY), "m", max_retries=0, client=client_for(lambda r: httpx.Response(status, text="boom"))
    )
    with pytest.raises(exc) as e:
        p.complete([ChatMessage("user", "x")])
    assert "boom" not in e.value.message  # provider text never forwarded


def test_timeout_and_network_errors():
    def timeout(request):
        raise httpx.ReadTimeout("slow")

    def network(request):
        raise httpx.ConnectError("down")

    with pytest.raises(ProviderTimeoutError):
        GroqChatProvider(SecretStr("k"), "m", max_retries=0, client=client_for(timeout)).complete(
            [ChatMessage("user", "x")]
        )
    with pytest.raises(ProviderUnavailableError):
        GroqChatProvider(SecretStr("k"), "m", max_retries=0, client=client_for(network)).complete(
            [ChatMessage("user", "x")]
        )


def test_bounded_retry_then_success():
    calls = {"n": 0}

    def handler(request):
        calls["n"] += 1
        return httpx.Response(503) if calls["n"] < 3 else groq_ok(request)

    sleeps = []
    p = GroqChatProvider(SecretStr("k"), "m", max_retries=2, client=client_for(handler), sleep=sleeps.append)
    assert p.complete([ChatMessage("user", "x")]).text == "hello"
    assert calls["n"] == 3 and len(sleeps) == 2


def test_retries_are_bounded():
    calls = {"n": 0}

    def handler(request):
        calls["n"] += 1
        return httpx.Response(500)

    p = GroqChatProvider(SecretStr("k"), "m", max_retries=2, client=client_for(handler), sleep=lambda s: None)
    with pytest.raises(ProviderUnavailableError):
        p.complete([ChatMessage("user", "x")])
    assert calls["n"] == 3


def test_rate_limit_retry_after_honoured_when_short_and_surfaced_when_long():
    calls = {"n": 0}

    def short(request):
        calls["n"] += 1
        return httpx.Response(429, headers={"retry-after": "1"}) if calls["n"] == 1 else groq_ok(request)

    waits = []
    GroqChatProvider(SecretStr("k"), "m", client=client_for(short), sleep=waits.append).complete(
        [ChatMessage("user", "x")]
    )
    assert waits == [1.0]

    def long(request):
        return httpx.Response(429, headers={"retry-after": "120"})

    with pytest.raises(ProviderRateLimitedError) as e:
        GroqChatProvider(SecretStr("k"), "m", client=client_for(long), sleep=lambda s: None).complete(
            [ChatMessage("user", "x")]
        )
    assert e.value.headers == {"Retry-After": "120"}


@pytest.mark.parametrize(
    "payload",
    [{}, {"choices": []}, {"choices": [{"message": {"content": ""}}]}, {"choices": [{"message": {}}]}],
)
def test_groq_malformed_response(payload):
    p = GroqChatProvider(SecretStr("k"), "m", client=client_for(lambda r: httpx.Response(200, json=payload)))
    with pytest.raises(ProviderInvalidResponseError):
        p.complete([ChatMessage("user", "x")])


def gemini_response(text: str) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "candidates": [{"content": {"parts": [{"text": text}]}}],
            "usageMetadata": {"promptTokenCount": 10, "candidatesTokenCount": 4, "totalTokenCount": 14},
        },
    )


def test_gemini_extraction_parsing_and_fenced_json():
    doc = {"summary": "S", "page_count": 2, "sections": [{"page": 1, "text": "A"}, {"page": "x", "text": "B"}]}
    p = GeminiDocumentProvider(
        SecretStr("k"), "m", client=client_for(lambda r: gemini_response("```json\n" + json.dumps(doc) + "\n```"))
    )
    r = p.extract(b"%PDF-", "application/pdf")
    assert [(s.page, s.text) for s in r.sections] == [(1, "A"), (None, "B")]  # bad page -> None, not invented
    assert r.summary == "S" and r.page_count == 2 and r.usage.total_tokens == 14


@pytest.mark.parametrize("text", ["not json", '{"sections": "x"}', "[]", '{"summary": "x"}'])
def test_gemini_malformed_output_rejected(text):
    p = GeminiDocumentProvider(SecretStr("k"), "m", client=client_for(lambda r: gemini_response(text)))
    with pytest.raises(ProviderInvalidResponseError):
        p.extract(b"x", "application/pdf")


def test_gemini_no_candidates_is_invalid_response_and_400_is_rejected_input():
    p = GeminiDocumentProvider(SecretStr("k"), "m", client=client_for(lambda r: httpx.Response(200, json={})))
    with pytest.raises(ProviderInvalidResponseError):
        p.extract(b"x", "application/pdf")
    p = GeminiDocumentProvider(
        SecretStr("k"), "m", max_retries=0, client=client_for(lambda r: httpx.Response(400))
    )
    with pytest.raises(ProviderRejectedInputError):
        p.extract(b"x", "application/pdf")
