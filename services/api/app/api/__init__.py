from fastapi import APIRouter

from app.api import goals, health

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(goals.router)
