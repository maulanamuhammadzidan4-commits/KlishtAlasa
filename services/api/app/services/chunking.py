"""Deterministic text chunking with locally computed line ranges."""

from dataclasses import dataclass

CHUNK_SIZE = 1200
MAX_CHUNKS_PER_SOURCE = 2000


@dataclass(frozen=True)
class Chunk:
    text: str
    start_line: int  # 1-based, within the section it came from
    end_line: int


def chunk_text(text: str, size: int = CHUNK_SIZE) -> list[Chunk]:
    """Split on line boundaries into chunks of roughly ``size`` characters.

    Over-long lines are split hard. Blank-only chunks are dropped.
    """
    chunks: list[Chunk] = []
    buf: list[str] = []
    buf_len = 0
    start = 1

    def flush(end_line: int) -> None:
        nonlocal buf, buf_len, start
        body = "\n".join(buf).strip()
        if body:
            chunks.append(Chunk(body, start, max(start, end_line)))
        buf, buf_len = [], 0
        start = end_line + 1

    for lineno, raw in enumerate(text.splitlines(), start=1):
        line = raw.rstrip()
        pieces = [line[i : i + size] for i in range(0, len(line), size)] or [""]
        for piece in pieces:
            if buf and buf_len + len(piece) + 1 > size:
                flush(lineno - 1 if piece is pieces[0] else lineno)
            buf.append(piece)
            buf_len += len(piece) + 1
    flush(len(text.splitlines()))
    return chunks
