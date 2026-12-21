"""Background processing: Extract -> Process -> Chunk -> Index.

Runs in a FastAPI background task with its own DB session. Every outcome ends
in a persisted terminal state (``ready`` or ``failed``); the uploaded file is
never deleted because processing failed.
"""

import logging
from collections.abc import Callable

from sqlalchemy import delete, text, update
from sqlalchemy.orm import Session

from app.ai.base import ExtractedSection
from app.ai.errors import AiError
from app.ai.factory import ProviderFactory
from app.core.config import Settings
from app.db.types import utcnow
from app.models.source import FTS_TABLE, DocumentChunk, SourceDocument, SourceStatus
from app.services import sources as source_service
from app.services.chunking import MAX_CHUNKS_PER_SOURCE, chunk_text

logger = logging.getLogger(__name__)

NO_TEXT_CODE = "NO_TEXT_EXTRACTED"
STORAGE_CODE = "STORAGE_ERROR"
INTERNAL_CODE = "INTERNAL_ERROR"


class _Failure(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def process_source(
    session_factory: Callable[[], Session],
    settings: Settings,
    providers: ProviderFactory,
    source_id: str,
) -> None:
    with session_factory() as db:
        if not _claim(db, source_id):
            return  # already claimed, deleted, or not pending
        try:
            _run(db, settings, providers, source_id)
        except _Failure as failure:
            _mark_failed(db, source_id, failure.code, failure.message)
        except AiError as exc:
            # exc.message is fixed client-safe text; provider bodies never reach it.
            _mark_failed(db, source_id, exc.code, exc.message)
        except Exception as exc:  # never leave a source stuck in "processing"
            logger.error("source processing failed: %s", type(exc).__name__)
            _mark_failed(db, source_id, INTERNAL_CODE, "Processing failed unexpectedly. Retry the source.")


def _claim(db: Session, source_id: str) -> bool:
    """Atomically move pending -> processing so only one worker proceeds."""
    attempts = db.scalar(
        text("SELECT processing_attempts FROM source_documents WHERE id = :id"), {"id": source_id}
    )
    if attempts is None:
        return False
    result = db.execute(
        update(SourceDocument)
        .where(SourceDocument.id == source_id, SourceDocument.status == SourceStatus.PENDING.value)
        .values(
            status=SourceStatus.PROCESSING.value,
            processing_attempts=attempts + 1,
            error_code=None,
            error_message=None,
            updated_at=utcnow(),
        )
    )
    db.commit()
    return result.rowcount == 1


def _run(db: Session, settings: Settings, providers: ProviderFactory, source_id: str) -> None:
    source = db.get(SourceDocument, source_id)
    if source is None:
        return
    try:
        data = source_service.storage_path(settings, source.storage_name).read_bytes()
    except OSError:
        raise _Failure(STORAGE_CODE, "The stored file could not be read.") from None

    summary: str | None = None
    page_count: int | None = None
    sections: list[tuple[str | None, str]]  # (page locator or None, text)
    if source.media_type == source_service.TXT:
        # Local, no provider call at all.
        sections = [(None, data.decode("utf-8-sig", errors="replace"))]
        local_lines = True
    else:
        result = providers.document().extract(data, source.media_type)
        summary = result.summary
        page_count = result.page_count
        sections = [(_page_locator(sec, page_count), sec.text) for sec in result.sections]
        local_lines = False

    rows: list[tuple[str, str | None]] = []
    for locator, body in sections:
        for chunk in chunk_text(body):
            loc = locator
            if local_lines:
                loc = f"lines {chunk.start_line}-{chunk.end_line}"
            rows.append((chunk.text, loc))
    if not rows:
        raise _Failure(NO_TEXT_CODE, "No readable text could be extracted from this file.")
    rows = rows[:MAX_CHUNKS_PER_SOURCE]

    # Source may have been deleted while the provider was working.
    if db.get(SourceDocument, source_id) is None:
        return
    _replace_chunks(db, source_id, rows)
    db.execute(
        update(SourceDocument)
        .where(SourceDocument.id == source_id)
        .values(
            status=SourceStatus.READY.value,
            summary=summary,
            page_count=page_count,
            chunk_count=len(rows),
            error_code=None,
            error_message=None,
            processed_at=utcnow(),
            updated_at=utcnow(),
        )
    )
    db.commit()


def _page_locator(section: ExtractedSection, page_count: int | None) -> str | None:
    """Only provider-reported, plausible pages become locators. Nothing is inferred."""
    if section.page is None:
        return None
    if page_count is not None and section.page > page_count:
        return None
    return f"page {section.page}"


def _replace_chunks(db: Session, source_id: str, rows: list[tuple[str, str | None]]) -> None:
    db.execute(text(f"DELETE FROM {FTS_TABLE} WHERE source_id = :sid"), {"sid": source_id})
    db.execute(delete(DocumentChunk).where(DocumentChunk.source_id == source_id))
    for index, (body, locator) in enumerate(rows):
        chunk = DocumentChunk(source_id=source_id, chunk_index=index, text=body, locator=locator)
        db.add(chunk)
        db.flush()
        db.execute(
            text(f"INSERT INTO {FTS_TABLE} (text, chunk_id, source_id) VALUES (:t, :c, :s)"),
            {"t": body, "c": chunk.id, "s": source_id},
        )


def _mark_failed(db: Session, source_id: str, code: str, message: str) -> None:
    db.rollback()
    db.execute(
        update(SourceDocument)
        .where(SourceDocument.id == source_id)
        .values(
            status=SourceStatus.FAILED.value,
            error_code=code,
            error_message=message[:300],
            updated_at=utcnow(),
        )
    )
    db.commit()
