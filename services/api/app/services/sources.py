"""Source document upload, validation, storage, listing, retry and deletion."""

import hashlib
import logging
import os
import re
from datetime import timedelta
from pathlib import Path
from typing import BinaryIO
from uuid import UUID, uuid4

from sqlalchemy import delete, func, select, update
from sqlalchemy import text as _text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.errors import ApiError, DomainValidationError, InvalidOperationError, NotFoundError
from app.db.types import utcnow
from app.models.source import FTS_TABLE, DocumentChunk, SourceDocument, SourceStatus

logger = logging.getLogger(__name__)

PDF = "application/pdf"
PNG = "image/png"
JPEG = "image/jpeg"
TXT = "text/plain"

FTS_DELETE_BY_SOURCE = _text(f"DELETE FROM {FTS_TABLE} WHERE source_id = :sid")

INTERRUPTED_CODE = "PROCESSING_INTERRUPTED"
INTERRUPTED_MESSAGE = "Processing was interrupted. Retry the source."


class PayloadTooLargeError(ApiError):
    status_code = 413
    code = "PAYLOAD_TOO_LARGE"


def detect_media_type(data: bytes) -> str | None:
    """Decide type from content (magic bytes), never from name or client MIME."""
    if data.startswith(b"%PDF-"):
        return PDF
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return PNG
    if data.startswith(b"\xff\xd8\xff"):
        return JPEG
    if b"\x00" not in data:
        try:
            data.decode("utf-8-sig")
        except UnicodeDecodeError:
            return None
        return TXT
    return None


_CONTROL = re.compile(r"[\x00-\x1f\x7f]")


def sanitize_filename(name: str | None) -> str:
    base = os.path.basename((name or "").replace("\\", "/"))
    base = _CONTROL.sub("", base).strip()[:255]
    return base or "upload"


def read_limited(stream: BinaryIO, max_bytes: int) -> bytes:
    chunks: list[bytes] = []
    total = 0
    while True:
        block = stream.read(64 * 1024)
        if not block:
            break
        total += len(block)
        if total > max_bytes:
            raise PayloadTooLargeError(f"The file exceeds the {max_bytes} byte upload limit.")
        chunks.append(block)
    return b"".join(chunks)


def storage_path(settings: Settings, storage_name: str) -> Path:
    # storage_name is always a generated "<uuid>.bin"; re-check defensively.
    if not re.fullmatch(r"[0-9a-f-]{36}\.bin", storage_name):
        raise ValueError("invalid storage name")
    return Path(settings.sources_dir).expanduser() / storage_name


def _write_file(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as fh:
        fh.write(data)
    os.replace(tmp, path)


def get_source(db: Session, source_id: UUID | str) -> SourceDocument:
    source = db.get(SourceDocument, str(source_id))
    if source is None:
        raise NotFoundError("Source document not found.")
    return source


def create_source(
    db: Session, settings: Settings, *, filename: str | None, data: bytes, title: str | None
) -> tuple[SourceDocument, bool]:
    """Validate, store and register an upload. Returns (source, created)."""
    if not data:
        raise DomainValidationError(
            "The request is invalid.", [{"field": "file", "issue": "The file is empty."}]
        )
    media_type = detect_media_type(data)
    if media_type is None:
        raise DomainValidationError(
            "The request is invalid.",
            [{"field": "file", "issue": "Unsupported file type. Allowed: PDF, PNG, JPEG, TXT."}],
        )
    digest = hashlib.sha256(data).hexdigest()
    existing = db.scalar(select(SourceDocument).where(SourceDocument.content_sha256 == digest))
    if existing is not None:
        return existing, False

    display_name = sanitize_filename(filename)
    clean_title = (title or "").strip() or Path(display_name).stem or "Untitled"
    if len(clean_title) > 120:
        if title and title.strip():
            raise DomainValidationError(
                "The request is invalid.",
                [{"field": "title", "issue": "Title must be at most 120 characters."}],
            )
        clean_title = clean_title[:120]

    source_id = str(uuid4())
    storage_name = f"{uuid4()}.bin"
    path = storage_path(settings, storage_name)
    try:
        _write_file(path, data)
    except OSError:
        logger.exception("source file write failed")
        raise ApiError("The file could not be stored.") from None

    source = SourceDocument(
        id=source_id,
        title=clean_title,
        original_filename=display_name,
        media_type=media_type,
        size_bytes=len(data),
        content_sha256=digest,
        storage_name=storage_name,
        status=SourceStatus.PENDING.value,
    )
    db.add(source)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        path.unlink(missing_ok=True)
        # Concurrent identical upload won the race: return that record.
        winner = db.scalar(select(SourceDocument).where(SourceDocument.content_sha256 == digest))
        if winner is None:
            raise
        return winner, False
    except Exception:
        db.rollback()
        path.unlink(missing_ok=True)
        raise
    return source, True


def sweep_interrupted(db: Session, settings: Settings) -> None:
    """Mark 'processing' sources with no progress for a while as failed.

    Covers a server restart or crash mid-processing; the user can then retry.
    """
    cutoff = utcnow() - timedelta(seconds=settings.processing_stale_seconds)
    result = db.execute(
        update(SourceDocument)
        .where(SourceDocument.status == SourceStatus.PROCESSING.value, SourceDocument.updated_at < cutoff)
        .values(
            status=SourceStatus.FAILED.value,
            error_code=INTERRUPTED_CODE,
            error_message=INTERRUPTED_MESSAGE,
            updated_at=utcnow(),
        )
    )
    if result.rowcount:
        db.commit()


def list_sources(
    db: Session, settings: Settings, *, status: str | None, limit: int, offset: int
) -> tuple[list[SourceDocument], int]:
    sweep_interrupted(db, settings)
    where = [SourceDocument.status == status] if status else []
    total = db.scalar(select(func.count()).select_from(SourceDocument).where(*where)) or 0
    items = db.scalars(
        select(SourceDocument)
        .where(*where)
        .order_by(SourceDocument.created_at.desc(), SourceDocument.id)
        .limit(limit)
        .offset(offset)
    ).all()
    return list(items), total


def get_source_swept(db: Session, settings: Settings, source_id: UUID) -> SourceDocument:
    sweep_interrupted(db, settings)
    source = get_source(db, source_id)
    db.refresh(source)
    return source


def prepare_retry(db: Session, settings: Settings, source_id: UUID) -> SourceDocument:
    """failed -> pending (explicit retry). Any other state is an invalid operation."""
    sweep_interrupted(db, settings)
    source = get_source(db, source_id)
    result = db.execute(
        update(SourceDocument)
        .where(SourceDocument.id == source.id, SourceDocument.status == SourceStatus.FAILED.value)
        .values(
            status=SourceStatus.PENDING.value,
            error_code=None,
            error_message=None,
            updated_at=utcnow(),
        )
    )
    db.commit()
    if result.rowcount == 0:
        db.refresh(source)
        raise InvalidOperationError(
            f"Only failed sources can be retried (current status: {source.status})."
        )
    db.refresh(source)
    return source


def delete_source(db: Session, settings: Settings, source_id: UUID) -> None:
    """Remove the source, its chunks, FTS rows and stored file."""
    source = get_source(db, source_id)
    storage_name = source.storage_name
    db.execute(FTS_DELETE_BY_SOURCE, {"sid": source.id})
    db.execute(delete(DocumentChunk).where(DocumentChunk.source_id == source.id))
    db.delete(source)
    db.commit()
    try:
        storage_path(settings, storage_name).unlink(missing_ok=True)
    except OSError:
        logger.warning("could not remove stored file for deleted source")

