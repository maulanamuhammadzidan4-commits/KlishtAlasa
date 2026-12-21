"""Environment-driven application settings (Pydantic Settings)."""

from functools import lru_cache
from typing import Literal

from pydantic import AliasChoices, Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings.

    Values come from environment variables prefixed with ``KLISHTALASA_``
    or from an optional local ``.env`` file. No secrets are defaulted here.
    """

    model_config = SettingsConfigDict(
        env_prefix="KLISHTALASA_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        populate_by_name=True,
    )

    app_name: str = "KlishtAlasa API"
    app_version: str = "0.1.0"
    environment: Literal["development", "test", "production"] = "development"
    api_v1_prefix: str = "/api/v1"

    # Any SQLAlchemy URL; SQLite is the approved baseline.
    database_url: str = "sqlite:///./data/klishtalasa.db"
    database_echo: bool = False

    # Explicit allowlist only. CORS is a browser safeguard, NOT authentication.
    # Env var must be a JSON list, e.g. ["http://127.0.0.1:5173"].
    cors_allowed_origins: list[str] = ["http://127.0.0.1:5173"]

    # --- Browser extension ingestion (docs/API.md, "Extension authentication") ---
    # Shared secret for POST /extension/*. Unset => ingestion is disabled (503).
    # Generate: python -c "import secrets; print(secrets.token_urlsafe(32))"
    extension_token: SecretStr | None = None
    # Host header allowlist (DNS-rebinding protection) for extension endpoints.
    extension_allowed_hosts: list[str] = ["127.0.0.1", "localhost", "[::1]"]
    # Origins a browser may send with extension requests, e.g.
    # ["moz-extension://<uuid>"]. A request without an Origin header (non-browser
    # client) is accepted if the token is valid; a request with an Origin that is
    # not listed here is always rejected.
    extension_allowed_origins: list[str] = []

    # --- Optional external AI (docs/API.md, "AI Supervisor backend") ---
    # Master switch. False (default): no external AI request is ever made.
    ai_enabled: bool = False
    # Chat role (Groq). Unprefixed GROQ_* names are accepted as documented.
    groq_api_key: SecretStr | None = Field(
        default=None, validation_alias=AliasChoices("KLISHTALASA_GROQ_API_KEY", "GROQ_API_KEY")
    )
    groq_model: str = Field(
        default="openai/gpt-oss-120b",
        validation_alias=AliasChoices("KLISHTALASA_GROQ_MODEL", "GROQ_MODEL"),
    )
    # Document role (Gemini). Independent key; never used for chat.
    gemini_api_key: SecretStr | None = Field(
        default=None, validation_alias=AliasChoices("KLISHTALASA_GEMINI_API_KEY", "GEMINI_API_KEY")
    )
    gemini_model: str = Field(
        default="gemini-3.8-flash",
        validation_alias=AliasChoices("KLISHTALASA_GEMINI_MODEL", "GEMINI_MODEL"),
    )
    ai_timeout_seconds: float = Field(default=60.0, gt=0, le=300)
    ai_max_retries: int = Field(default=2, ge=0, le=3)

    # Source documents: stored outside any static/public directory.
    sources_dir: str = "./data/sources"
    max_upload_bytes: int = Field(default=10 * 1024 * 1024, gt=0)
    # A source stuck in "processing" longer than this is treated as interrupted.
    processing_stale_seconds: int = Field(default=300, gt=0)

    @field_validator("groq_api_key", "gemini_api_key")
    @classmethod
    def _blank_key_is_unset(cls, value: SecretStr | None) -> SecretStr | None:
        if value is None or not value.get_secret_value().strip():
            return None
        return SecretStr(value.get_secret_value().strip())

    @field_validator("extension_token")
    @classmethod
    def _validate_extension_token(cls, value: SecretStr | None) -> SecretStr | None:
        if value is None:
            return None
        secret = value.get_secret_value().strip()
        if not secret:
            return None  # blank env var == not configured
        if len(secret) < 32:
            raise ValueError("KLISHTALASA_EXTENSION_TOKEN must be at least 32 characters.")
        return SecretStr(secret)

    @field_validator("extension_allowed_hosts")
    @classmethod
    def _normalize_hosts(cls, value: list[str]) -> list[str]:
        return [h.strip().lower() for h in value if h.strip()]

    @field_validator("extension_allowed_origins")
    @classmethod
    def _normalize_ext_origins(cls, value: list[str]) -> list[str]:
        cleaned = [o.strip().rstrip("/") for o in value if o.strip()]
        if any("*" in o for o in cleaned):
            raise ValueError("Wildcard extension origins are not allowed.")
        return cleaned

    @field_validator("cors_allowed_origins")
    @classmethod
    def _reject_wildcard_origin(cls, value: list[str]) -> list[str]:
        cleaned = [origin.strip().rstrip("/") for origin in value]
        if any(origin == "*" or "*" in origin for origin in cleaned):
            raise ValueError("Wildcard CORS origins are not allowed; list explicit origins.")
        return cleaned


@lru_cache
def get_settings() -> Settings:
    """Return the cached settings instance."""
    return Settings()
