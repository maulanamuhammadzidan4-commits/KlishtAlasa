from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.models.source import SourceStatus


class SourceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    original_filename: str
    media_type: str
    size_bytes: int
    content_sha256: str
    status: SourceStatus
    error_code: str | None
    error_message: str | None
    processing_attempts: int
    page_count: int | None
    chunk_count: int
    summary: str | None
    created_at: datetime
    updated_at: datetime
    processed_at: datetime | None
