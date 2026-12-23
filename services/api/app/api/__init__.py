from fastapi import APIRouter

from app.api import (
    achievements,
    activities,
    conversations,
    domain_overrides,
    goals,
    health,
    policies,
    recommendations,
    sources,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(goals.router)
api_router.include_router(activities.extension_router)
api_router.include_router(activities.router)
api_router.include_router(domain_overrides.router)
api_router.include_router(sources.router)
api_router.include_router(conversations.router)
api_router.include_router(recommendations.router)
api_router.include_router(achievements.router)
api_router.include_router(policies.router)
api_router.include_router(policies.extension_router)
