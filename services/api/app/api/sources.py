from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Query, Response, UploadFile
from sqlalchemy.orm import Session, sessionmaker

from app.ai.factory import ProviderFactory, get_provider_factory
from app.core.config import Settings, get_settings
from app.db.session import get_db, get_session_factory
from app.models.source import SourceStatus
from app.schemas.common import DataResponse, ErrorResponse, ListResponse, PageMeta
from app.schemas.source import SourceRead
from app.services import source_processing
from app.services import sources as source_service

router = APIRouter(prefix="/sources", tags=["sources"])

DbSession = Annotated[Session, Depends(get_db)]
Config = Annotated[Settings, Depends(get_settings)]
Providers = Annotated[ProviderFactory, Depends(get_provider_factory)]
SessionFactory = Annotated[sessionmaker, Depends(get_session_factory)]

_NOT_FOUND = {404: {"model": ErrorResponse, "description": "Source not found"}}
MAX_LIMIT = 100
DEFAULT_LIMIT = 50


@router.post(
    "",
    response_model=DataResponse[SourceRead],
    status_code=201,
    responses={
        200: {"description": "Identical content already uploaded; existing source returned"},
        413: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
    },
)
def upload_source(
    response: Response,
    background: BackgroundTasks,
    db: DbSession,
    settings: Config,
    providers: Providers,
    factory: SessionFactory,
    file: Annotated[UploadFile, File()],
    title: Annotated[str | None, Form()] = None,
) -> DataResponse[SourceRead]:
    data = source_service.read_limited(file.file, settings.max_upload_bytes)
    source, created = source_service.create_source(
        db, settings, filename=file.filename, data=data, title=title
    )
    if created:
        background.add_task(source_processing.process_source, factory, settings, providers, source.id)
    else:
        response.status_code = 200  # duplicate content: nothing is reprocessed
    return DataResponse[SourceRead](data=SourceRead.model_validate(source))


@router.get("", response_model=ListResponse[SourceRead], responses={422: {"model": ErrorResponse}})
def list_sources(
    db: DbSession,
    settings: Config,
    status: SourceStatus | None = None,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ListResponse[SourceRead]:
    items, total = source_service.list_sources(
        db, settings, status=status.value if status else None, limit=limit, offset=offset
    )
    return ListResponse[SourceRead](
        data=[SourceRead.model_validate(s) for s in items],
        meta=PageMeta(limit=limit, offset=offset, total=total),
    )


@router.get("/{source_id}", response_model=DataResponse[SourceRead], responses=_NOT_FOUND)
def get_source(source_id: UUID, db: DbSession, settings: Config) -> DataResponse[SourceRead]:
    return DataResponse[SourceRead](
        data=SourceRead.model_validate(source_service.get_source_swept(db, settings, source_id))
    )


@router.post(
    "/{source_id}/retry",
    response_model=DataResponse[SourceRead],
    status_code=202,
    responses={**_NOT_FOUND, 400: {"model": ErrorResponse}},
)
def retry_source(
    source_id: UUID,
    background: BackgroundTasks,
    db: DbSession,
    settings: Config,
    providers: Providers,
    factory: SessionFactory,
) -> DataResponse[SourceRead]:
    source = source_service.prepare_retry(db, settings, source_id)
    background.add_task(source_processing.process_source, factory, settings, providers, source.id)
    return DataResponse[SourceRead](data=SourceRead.model_validate(source))


@router.delete("/{source_id}", status_code=204, responses=_NOT_FOUND)
def delete_source(source_id: UUID, db: DbSession, settings: Config) -> Response:
    source_service.delete_source(db, settings, source_id)
    return Response(status_code=204)
