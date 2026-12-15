from fastapi import APIRouter

from app.core.config import get_settings
from app.schemas.health import HealthResponse, HealthStatus

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def get_health() -> HealthResponse:
    """Process liveness check. Does not touch the database."""
    settings = get_settings()
    return HealthResponse(
        data=HealthStatus(
            status="ok",
            service=settings.app_name,
            version=settings.app_version,
        )
    )
