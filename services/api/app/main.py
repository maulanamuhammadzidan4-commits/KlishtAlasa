"""FastAPI application entrypoint."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import api_router
from app.core.body_limit import MAX_INGEST_BODY_BYTES, BodySizeLimitMiddleware
from app.core.config import get_settings
from app.core.errors import register_exception_handlers


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title=settings.app_name, version=settings.app_version)

    # Explicit origin allowlist, no wildcard, no credentials (no cookie auth).
    # This only controls which browser origins may read responses; it does not
    # authenticate or authorize anything.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Accept", "Content-Type"],
    )

    app.add_middleware(
        BodySizeLimitMiddleware,
        path_suffix="/extension/activity-events",
        max_bytes=MAX_INGEST_BODY_BYTES,
    )

    register_exception_handlers(app)
    app.include_router(api_router, prefix=settings.api_v1_prefix)
    return app


app = create_app()
