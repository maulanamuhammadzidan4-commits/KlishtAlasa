"""Local retrieval over SQLite FTS5 (no embeddings, no third API key)."""

import re
from dataclasses import dataclass

from sqlalchemy import bindparam, text
from sqlalchemy.orm import Session

from app.models.source import FTS_TABLE

MAX_QUERY_TERMS = 12
DEFAULT_TOP_K = 5
CHUNK_CHAR_BUDGET = 6000  # total characters of excerpts sent to the provider

_TOKEN = re.compile(r"\w+", re.UNICODE)


@dataclass(frozen=True)
class Hit:
    chunk_id: str
    source_id: str
    source_title: str
    locator: str | None
    text: str


def build_match_query(query: str) -> str | None:
    """Turn free text into a safe FTS5 OR query (every term quoted)."""
    terms: list[str] = []
    for tok in _TOKEN.findall(query.lower()):
        if len(tok) >= 2 and tok not in terms:
            terms.append(tok)
        if len(terms) >= MAX_QUERY_TERMS:
            break
    if not terms:
        return None
    return " OR ".join(f'"{t}"' for t in terms)


def search(
    db: Session, query: str, source_ids: list[str], *, top_k: int = DEFAULT_TOP_K
) -> list[Hit]:
    """Top chunks from the given READY sources only. Empty list if nothing matches."""
    match = build_match_query(query)
    if match is None or not source_ids:
        return []
    stmt = text(
        f"""
        SELECT c.id, c.source_id, c.locator, c.text, s.title
        FROM {FTS_TABLE}
        JOIN document_chunks c ON c.id = {FTS_TABLE}.chunk_id
        JOIN source_documents s ON s.id = c.source_id
        WHERE {FTS_TABLE} MATCH :q AND s.status = 'ready' AND s.id IN :ids
        ORDER BY bm25({FTS_TABLE}), c.source_id, c.chunk_index
        LIMIT :n
        """
    ).bindparams(bindparam("ids", expanding=True))
    rows = db.execute(stmt, {"q": match, "ids": list(source_ids), "n": top_k}).all()
    hits: list[Hit] = []
    used = 0
    for row in rows:
        body = row.text
        if used + len(body) > CHUNK_CHAR_BUDGET:
            body = body[: max(0, CHUNK_CHAR_BUDGET - used)]
        if not body:
            break
        used += len(body)
        hits.append(Hit(row.id, row.source_id, row.title, row.locator, body))
    return hits
