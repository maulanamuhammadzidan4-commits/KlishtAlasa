"""Source documents: upload, processing, retry, retrieval, deletion."""

import io
from datetime import timedelta

import pytest
from sqlalchemy import text

from app.ai.base import ExtractedSection, ExtractionResult
from app.ai.errors import AiDisabledError, ProviderRejectedInputError, ProviderUnavailableError
from app.core.config import Settings, get_settings
from app.db.types import utcnow
from app.ai.factory import ProviderFactory, get_provider_factory
from app.main import app

PDF = b"%PDF-1.4 fake pdf body"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
JPG = b"\xff\xd8\xff\xe0" + b"\x00" * 16


def upload(client, content=PDF, name="notes.pdf", **form):
    return client.post("/api/v1/sources", files={"file": (name, io.BytesIO(content))}, data=form)


def test_upload_pdf_processes_and_becomes_ready(client, ai):
    r = upload(client, title="Algebra")
    assert r.status_code == 201
    created = r.json()["data"]
    assert created["title"] == "Algebra" and created["media_type"] == "application/pdf"
    # TestClient runs background tasks before returning, so processing is done.
    detail = client.get(f"/api/v1/sources/{created['id']}").json()["data"]
    assert detail["status"] == "ready" and detail["chunk_count"] == 1
    assert detail["summary"] == "A short algebra note." and detail["processing_attempts"] == 1
    assert ai.document_provider.calls == [(len(PDF), "application/pdf")]


@pytest.mark.parametrize("content,name", [(PNG, "a.png"), (JPG, "a.jpg")])
def test_images_go_through_document_provider(client, ai, content, name):
    r = upload(client, content, name)
    assert r.status_code == 201
    assert ai.document_provider.calls[-1][1] in ("image/png", "image/jpeg")


def test_txt_is_processed_locally_without_any_provider(client, ai):
    ai.document_error = ProviderUnavailableError()  # would fail if called
    body = ("line one about photosynthesis\n" * 80).encode()
    sid = upload(client, body, "bio.txt").json()["data"]["id"]
    d = client.get(f"/api/v1/sources/{sid}").json()["data"]
    assert d["status"] == "ready" and d["chunk_count"] >= 2 and ai.document_provider.calls == []


def test_txt_works_even_when_ai_disabled(client, tmp_path):
    settings = Settings(ai_enabled=False, sources_dir=str(tmp_path / "s"), _env_file=None)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_provider_factory] = lambda: ProviderFactory(settings)
    sid = upload(client, b"hello local world", "a.txt").json()["data"]["id"]
    assert client.get(f"/api/v1/sources/{sid}").json()["data"]["status"] == "ready"


def test_pdf_with_ai_disabled_fails_retryably_and_keeps_file(client, tmp_path):
    settings = Settings(ai_enabled=False, sources_dir=str(tmp_path / "s"), _env_file=None)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_provider_factory] = lambda: ProviderFactory(settings)
    d = upload(client).json()["data"]
    d = client.get(f"/api/v1/sources/{d['id']}").json()["data"]
    assert d["status"] == "failed" and d["error_code"] == "AI_DISABLED"
    assert len(list((tmp_path / "s").glob("*.bin"))) == 1  # file preserved


def test_missing_document_provider_key_is_actionable_source_failure(client, tmp_path):
    settings = Settings(ai_enabled=True, groq_api_key="only-chat", sources_dir=str(tmp_path / "s"), _env_file=None)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_provider_factory] = lambda: ProviderFactory(settings)
    sid = upload(client).json()["data"]["id"]
    d = client.get(f"/api/v1/sources/{sid}").json()["data"]
    assert d["error_code"] == "AI_PROVIDER_NOT_CONFIGURED" and "GEMINI_API_KEY" in d["error_message"]


@pytest.mark.parametrize(
    "content,name",
    [(b"MZ\x90\x00\x03\x00\x00\x00", "evil.pdf"), (b"PK\x03\x04" + b"\x00" * 12, "a.docx"), (b"\xff\xfe\x00\x01bin", "a.txt"), (b"\x00\x01\x02", "a.txt")],
)
def test_invalid_formats_rejected_by_content_not_extension(client, ai, content, name):
    r = upload(client, content, name)
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"
    assert client.get("/api/v1/sources").json()["meta"]["total"] == 0


def test_empty_file_rejected(client, ai):
    assert upload(client, b"", "a.txt").status_code == 422


def test_upload_size_limit(client, ai, tmp_path):
    small = Settings(ai_enabled=True, max_upload_bytes=100, sources_dir=str(tmp_path / "s"), _env_file=None)
    app.dependency_overrides[get_settings] = lambda: small
    r = upload(client, b"a" * 101, "a.txt")
    assert r.status_code == 413 and r.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"


def test_unsafe_filename_never_used_as_path(client, ai, tmp_path):
    from app.services.sources import sanitize_filename

    assert sanitize_filename("../../etc/pa\x00ss\x1fwd.pdf") == "passwd.pdf"
    assert sanitize_filename("C:\\Users\\me\\notes.pdf") == "notes.pdf"
    r = upload(client, PDF, "../../etc/passwd.pdf")
    assert r.status_code == 201
    assert r.json()["data"]["original_filename"] == "passwd.pdf"
    files = list((tmp_path / "sources").iterdir())
    assert len(files) == 1 and files[0].suffix == ".bin" and "passwd" not in files[0].name
    assert not (tmp_path.parent / "passwd.pdf").exists()


def test_duplicate_content_returns_existing_without_reprocessing(client, ai):
    first = upload(client).json()["data"]
    second = upload(client, name="renamed.pdf")
    assert second.status_code == 200 and second.json()["data"]["id"] == first["id"]
    assert len(ai.document_provider.calls) == 1
    assert client.get("/api/v1/sources").json()["meta"]["total"] == 1


def test_provider_failure_marks_failed_preserves_file_and_retry_recovers(client, ai, tmp_path):
    ai.document_provider.result = ProviderUnavailableError()
    sid = upload(client).json()["data"]["id"]
    d = client.get(f"/api/v1/sources/{sid}").json()["data"]
    assert d["status"] == "failed" and d["error_code"] == "AI_PROVIDER_UNAVAILABLE"
    assert len(list((tmp_path / "sources").glob("*.bin"))) == 1

    ai.document_provider.result = ExtractionResult(sections=[ExtractedSection("Recovered text here", page=2)], page_count=3)
    r = client.post(f"/api/v1/sources/{sid}/retry")
    assert r.status_code == 202
    d = client.get(f"/api/v1/sources/{sid}").json()["data"]
    assert d["status"] == "ready" and d["processing_attempts"] == 2 and d["error_code"] is None


def test_provider_rejecting_valid_upload_is_a_documented_failure(client, ai):
    ai.document_provider.result = ProviderRejectedInputError()
    sid = upload(client).json()["data"]["id"]
    d = client.get(f"/api/v1/sources/{sid}").json()["data"]
    assert d["status"] == "failed" and d["error_code"] == "AI_PROVIDER_REJECTED_INPUT"


def test_empty_extraction_fails_with_no_text(client, ai):
    ai.document_provider.result = ExtractionResult(sections=[])
    sid = upload(client).json()["data"]["id"]
    assert client.get(f"/api/v1/sources/{sid}").json()["data"]["error_code"] == "NO_TEXT_EXTRACTED"


def test_retry_only_allowed_from_failed(client, ai):
    sid = upload(client).json()["data"]["id"]  # ready
    r = client.post(f"/api/v1/sources/{sid}/retry")
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_OPERATION"
    assert client.post("/api/v1/sources/00000000-0000-0000-0000-000000000000/retry").status_code == 404


def test_interrupted_processing_is_recoverable(client, ai):
    sid = upload(client).json()["data"]["id"]
    # Simulate a crash mid-processing: stuck in "processing" with an old timestamp.
    from app.db.session import get_db

    db = next(app.dependency_overrides[get_db]())
    db.execute(
        text("UPDATE source_documents SET status='processing', updated_at=:t WHERE id=:i"),
        {"t": utcnow() - timedelta(hours=1), "i": sid},
    )
    db.commit()
    d = client.get(f"/api/v1/sources/{sid}").json()["data"]
    assert d["status"] == "failed" and d["error_code"] == "PROCESSING_INTERRUPTED"
    assert client.post(f"/api/v1/sources/{sid}/retry").status_code == 202
    assert client.get(f"/api/v1/sources/{sid}").json()["data"]["status"] == "ready"


def test_recent_processing_is_not_swept(client, ai):
    from app.db.session import get_db

    sid = upload(client).json()["data"]["id"]
    db = next(app.dependency_overrides[get_db]())
    db.execute(text("UPDATE source_documents SET status='processing' WHERE id=:i"), {"i": sid})
    db.commit()
    assert client.get(f"/api/v1/sources/{sid}").json()["data"]["status"] == "processing"
    assert client.post(f"/api/v1/sources/{sid}/retry").status_code == 400


def test_list_filter_pagination_and_404(client, ai):
    upload(client, b"first txt", "a.txt")
    upload(client, b"second txt", "b.txt")
    ai.document_provider.result = ProviderUnavailableError()
    upload(client, PDF)
    assert client.get("/api/v1/sources").json()["meta"]["total"] == 3
    assert client.get("/api/v1/sources?status=failed").json()["meta"]["total"] == 1
    assert len(client.get("/api/v1/sources?limit=2").json()["data"]) == 2
    assert client.get("/api/v1/sources/not-a-uuid").status_code == 422
    assert client.get("/api/v1/sources/00000000-0000-0000-0000-000000000000").status_code == 404


def test_page_locators_only_when_provider_reports_them_and_plausible(client, ai):
    ai.document_provider.result = ExtractionResult(
        sections=[ExtractedSection("alpha content", page=2), ExtractedSection("beta content", page=99), ExtractedSection("gamma content")],
        page_count=5,
    )
    sid = upload(client).json()["data"]["id"]
    from app.db.session import get_db

    db = next(app.dependency_overrides[get_db]())
    rows = db.execute(text("SELECT locator FROM document_chunks WHERE source_id=:i ORDER BY chunk_index"), {"i": sid}).all()
    assert [r.locator for r in rows] == ["page 2", None, None]


def test_txt_locators_are_local_line_ranges(client, ai):
    body = "\n".join(f"line {i} " + "x" * 100 for i in range(1, 40)).encode()
    sid = upload(client, body, "n.txt").json()["data"]["id"]
    from app.db.session import get_db

    db = next(app.dependency_overrides[get_db]())
    first = db.execute(text("SELECT locator FROM document_chunks WHERE source_id=:i ORDER BY chunk_index LIMIT 1"), {"i": sid}).scalar()
    assert first.startswith("lines 1-")


def test_delete_removes_file_chunks_and_fts(client, ai, tmp_path):
    from app.db.session import get_db

    sid = upload(client).json()["data"]["id"]
    db = next(app.dependency_overrides[get_db]())
    assert db.execute(text("SELECT count(*) FROM document_chunks_fts")).scalar() == 1
    assert client.delete(f"/api/v1/sources/{sid}").status_code == 204
    assert client.get(f"/api/v1/sources/{sid}").status_code == 404
    assert db.execute(text("SELECT count(*) FROM document_chunks")).scalar() == 0
    assert db.execute(text("SELECT count(*) FROM document_chunks_fts")).scalar() == 0
    assert list((tmp_path / "sources").glob("*.bin")) == []
    assert client.delete(f"/api/v1/sources/{sid}").status_code == 404


def test_retrieval_only_ready_sources_and_safe_query(client, ai):
    from app.db.session import get_db
    from app.services import retrieval

    ready = upload(client, b"The discriminant decides quadratic roots", "q.txt").json()["data"]["id"]
    other = upload(client, b"Quadratic mention in unrelated source", "o.txt").json()["data"]["id"]
    db = next(app.dependency_overrides[get_db]())
    hits = retrieval.search(db, "quadratic roots", [ready])
    assert [h.source_id for h in hits] == [ready] and hits[0].locator.startswith("lines")
    assert retrieval.search(db, "quadratic", [ready, other]).__len__() == 2
    assert retrieval.search(db, "nonexistentterm", [ready]) == []
    # Hostile FTS syntax is neutralised, not executed.
    assert retrieval.search(db, '" OR * NEAR( -- ', [ready]) == []
    assert retrieval.search(db, "quadratic", []) == []
    db.execute(text("UPDATE source_documents SET status='failed' WHERE id=:i"), {"i": ready})
    db.commit()
    assert retrieval.search(db, "quadratic", [ready]) == []
