"""Environment-driven application settings (Pydantic Settings)."""

from functools import lru_cache
from typing import Literal

from pydantic import field_validator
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
