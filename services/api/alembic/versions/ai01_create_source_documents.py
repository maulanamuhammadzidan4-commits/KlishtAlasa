"""create source_documents, document_chunks and FTS5 index

Revision ID: ai01
Revises: 0002
Create Date: 2026-12-22

AI Supervisor source documents. Distinct revision id (not 0003) so it can
coexist with other pending migrations; final ordering is resolved at
integration by adjusting ``down_revision``. Only new objects are created.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "ai01"
down_revision: Union[str, Sequence[str], None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "source_documents",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("original_filename", sa.String(length=255), nullable=False),
        sa.Column("media_type", sa.String(length=50), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("content_sha256", sa.String(length=64), nullable=False),
        sa.Column("storage_name", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("error_code", sa.String(length=50), nullable=True),
        sa.Column("error_message", sa.String(length=300), nullable=True),
        sa.Column("processing_attempts", sa.Integer(), nullable=False),
        sa.Column("page_count", sa.Integer(), nullable=True),
        sa.Column("chunk_count", sa.Integer(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("processed_at", sa.DateTime(), nullable=True),
        sa.CheckConstraint(
            "status IN ('pending', 'processing', 'ready', 'failed')",
            name=op.f("ck_source_documents_status_valid"),
        ),
        sa.CheckConstraint(
            "length(title) BETWEEN 1 AND 120", name=op.f("ck_source_documents_title_length")
        ),
        sa.CheckConstraint("size_bytes >= 0", name=op.f("ck_source_documents_size_nonneg")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_source_documents")),
        sa.UniqueConstraint("content_sha256", name="uq_source_documents_content_sha256"),
    )
    op.create_index(op.f("ix_source_documents_status"), "source_documents", ["status"])

    op.create_table(
        "document_chunks",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("source_id", sa.String(length=36), nullable=False),
        sa.Column("chunk_index", sa.Integer(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("locator", sa.String(length=50), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["source_id"],
            ["source_documents.id"],
            name=op.f("fk_document_chunks_source_id_source_documents"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_document_chunks")),
        sa.UniqueConstraint("source_id", "chunk_index", name="uq_document_chunks_source_index"),
    )
    op.create_index(op.f("ix_document_chunks_source_id"), "document_chunks", ["source_id"])

    op.execute(
        "CREATE VIRTUAL TABLE IF NOT EXISTS document_chunks_fts USING fts5("
        "text, chunk_id UNINDEXED, source_id UNINDEXED, tokenize='unicode61 remove_diacritics 2')"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS document_chunks_fts")
    op.drop_index(op.f("ix_document_chunks_source_id"), table_name="document_chunks")
    op.drop_table("document_chunks")
    op.drop_index(op.f("ix_source_documents_status"), table_name="source_documents")
    op.drop_table("source_documents")
