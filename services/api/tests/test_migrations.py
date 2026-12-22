"""Alembic migrations run against a real, empty SQLite database (subprocess,
so the app settings are read fresh from the environment)."""

import os
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

API_ROOT = Path(__file__).resolve().parents[1]


def alembic(db_path: Path, *args: str) -> subprocess.CompletedProcess:
    env = {**os.environ, "KLISHTALASA_DATABASE_URL": f"sqlite:///{db_path}"}
    return subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=API_ROOT,
        env=env,
        capture_output=True,
        text=True,
    )


def current_head() -> str:
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    cfg = Config(str(API_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_ROOT / "alembic"))
    heads = ScriptDirectory.from_config(cfg).get_heads()
    assert len(heads) == 1, heads
    return heads[0]


def tables(db_path: Path) -> set[str]:
    with sqlite3.connect(db_path) as conn:
        rows = conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    return {r[0] for r in rows}


@pytest.fixture
def db_path(tmp_path):
    return tmp_path / "migrate.db"


def test_upgrade_from_empty_database(db_path):
    assert not db_path.exists()
    result = alembic(db_path, "upgrade", "head")
    assert result.returncode == 0, result.stderr
    assert {"goals", "alembic_version"} <= tables(db_path)

    with sqlite3.connect(db_path) as conn:
        version = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
        cols = {r[1] for r in conn.execute("PRAGMA table_info(goals)")}
    assert version == current_head()
    assert cols == {
        "id", "title", "description", "category", "parent_goal_id",
        "priority", "status", "target_date", "created_at", "updated_at",
    }


def test_migrations_match_models(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    result = alembic(db_path, "check")
    assert result.returncode == 0, result.stdout + result.stderr


def test_single_head():
    result = alembic(Path("/tmp/unused-heads.db"), "heads")
    assert result.returncode == 0, result.stderr
    assert result.stdout.count("(head)") == 1


def test_db_constraints_enforced(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    ts = "2026-01-01 00:00:00"
    with sqlite3.connect(db_path) as conn:
        conn.execute("PRAGMA foreign_keys=ON")

        def insert(**kw):
            row = dict(id="a", title="t", category="english", priority=2, status="active",
                       parent_goal_id=None, created_at=ts, updated_at=ts)
            row.update(kw)
            cols = ", ".join(row)
            marks = ", ".join("?" for _ in row)
            conn.execute(f"INSERT INTO goals ({cols}) VALUES ({marks})", list(row.values()))

        insert(id="ok")
        for bad in (
            dict(id="b1", category="physics"),
            dict(id="b2", priority=4),
            dict(id="b3", status="deleted"),
            dict(id="b4", parent_goal_id="b4"),
            dict(id="b5", parent_goal_id="missing"),
            dict(id="b6", title=""),
        ):
            with pytest.raises(sqlite3.IntegrityError):
                insert(**bad)


def test_downgrade_and_reupgrade(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    assert alembic(db_path, "downgrade", "base").returncode == 0
    assert "goals" not in tables(db_path)
    assert alembic(db_path, "upgrade", "head").returncode == 0
    assert "goals" in tables(db_path)


# ---------- activity_events (0002) ----------

def test_upgrade_from_0001_preserves_goals_and_adds_activity_events(db_path):
    assert alembic(db_path, "upgrade", "0001").returncode == 0
    with sqlite3.connect(db_path) as conn:
        conn.execute(
            "INSERT INTO goals (id, title, category, priority, status, created_at, updated_at) "
            "VALUES ('g1', 't', 'english', 2, 'active', '2026-01-01 00:00:00', '2026-01-01 00:00:00')"
        )
    assert "activity_events" not in tables(db_path)

    result = alembic(db_path, "upgrade", "head")
    assert result.returncode == 0, result.stderr
    assert "activity_events" in tables(db_path)
    with sqlite3.connect(db_path) as conn:
        assert conn.execute("SELECT count(*) FROM goals").fetchone()[0] == 1
        cols = {r[1] for r in conn.execute("PRAGMA table_info(activity_events)")}
        indexes = {r[1] for r in conn.execute("PRAGMA index_list(activity_events)")}
    assert cols == {
        "id", "event_id", "source", "browser", "domain", "started_at", "ended_at",
        "duration_seconds", "category", "classification_source", "created_at",
    }
    assert {
        "ix_activity_events_event_id", "ix_activity_events_started_at",
        "ix_activity_events_domain_started_at", "ix_activity_events_category_started_at",
    } <= indexes


def test_activity_events_constraints_enforced(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    ts = "2026-12-16 09:00:00"
    with sqlite3.connect(db_path) as conn:

        def insert(**kw):
            row = dict(
                id="a", event_id="e", source="browser", browser="firefox", domain="example.org",
                started_at=ts, ended_at="2026-12-16 09:10:00", duration_seconds=600,
                category="other", classification_source="rule", created_at=ts,
            )
            row.update(kw)
            cols = ", ".join(row)
            marks = ", ".join("?" for _ in row)
            conn.execute(f"INSERT INTO activity_events ({cols}) VALUES ({marks})", list(row.values()))

        insert()
        for bad in (
            dict(id="b1", event_id="e1", category="gaming"),
            dict(id="b2", event_id="e2", classification_source="ai"),
            dict(id="b3", event_id="e3", source="desktop"),
            dict(id="b4", event_id="e4", duration_seconds=-1),
            dict(id="b5", event_id="e5", ended_at=ts),  # ended == started
            dict(id="b6", event_id="e"),  # duplicate event_id
        ):
            with pytest.raises(sqlite3.IntegrityError):
                insert(**bad)


def test_downgrade_to_0001_removes_only_activity_events(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    assert alembic(db_path, "downgrade", "0001").returncode == 0
    assert "activity_events" not in tables(db_path)
    assert "goals" in tables(db_path)


# ---------- domain_classification_overrides (0003) ----------

ROW_TS = "2026-12-16 09:00:00"


def _insert_event(conn, n, domain, category, source):
    conn.execute(
        "INSERT INTO activity_events (id, event_id, source, browser, domain, started_at, ended_at, "
        "duration_seconds, category, classification_source, created_at) "
        "VALUES (?, ?, 'browser', 'firefox', ?, ?, '2026-12-16 09:10:00', 600, ?, ?, ?)",
        (f"id{n}", f"ev{n}", domain, ROW_TS, category, source, ROW_TS),
    )


def test_upgrade_0002_to_0003_preserves_every_existing_row(db_path):
    assert alembic(db_path, "upgrade", "0002").returncode == 0
    with sqlite3.connect(db_path) as conn:
        _insert_event(conn, 1, "netflix.com", "entertainment", "rule")
        _insert_event(conn, 2, "mystery.example", "unclassified", "unknown")
        _insert_event(conn, 3, "netflix.com", "research", "user")  # a legacy per-event correction
    with sqlite3.connect(db_path) as conn:
        before = conn.execute("SELECT * FROM activity_events ORDER BY id").fetchall()

    result = alembic(db_path, "upgrade", "head")
    assert result.returncode == 0, result.stderr

    with sqlite3.connect(db_path) as conn:
        after = conn.execute("SELECT * FROM activity_events ORDER BY id").fetchall()
        indexes = {r[1] for r in conn.execute("PRAGMA index_list(activity_events)")}
        cols = [r[1] for r in conn.execute("PRAGMA table_info(activity_events)")]
    assert after == before  # byte-for-byte identical data, same column order
    assert {
        "ix_activity_events_event_id", "ix_activity_events_started_at",
        "ix_activity_events_domain_started_at", "ix_activity_events_category_started_at",
    } <= indexes
    assert cols[-2:] == ["classification_source", "created_at"]
    assert "domain_classification_overrides" in tables(db_path)
    assert alembic(db_path, "check").returncode == 0  # models and migrations agree


def test_upgrade_0003_to_final_head_preserves_events_and_overrides(db_path):
    assert alembic(db_path, "upgrade", "0003").returncode == 0
    with sqlite3.connect(db_path) as conn:
        _insert_event(conn, 1, "netflix.com", "research", "override")
        _insert_event(conn, 2, "khanacademy.org", "learning", "rule")
        conn.execute(
            "INSERT INTO domain_classification_overrides VALUES ('netflix.com','research',?,?)",
            (ROW_TS, ROW_TS),
        )
        events_before = conn.execute(
            "SELECT * FROM activity_events ORDER BY id"
        ).fetchall()
        overrides_before = conn.execute(
            "SELECT * FROM domain_classification_overrides ORDER BY domain"
        ).fetchall()

    result = alembic(db_path, "upgrade", "head")
    assert result.returncode == 0, result.stderr

    with sqlite3.connect(db_path) as conn:
        events_after = conn.execute(
            "SELECT * FROM activity_events ORDER BY id"
        ).fetchall()
        overrides_after = conn.execute(
            "SELECT * FROM domain_classification_overrides ORDER BY domain"
        ).fetchall()
        version = conn.execute(
            "SELECT version_num FROM alembic_version"
        ).fetchone()[0]

    assert events_after == events_before
    assert overrides_after == overrides_before
    assert version == current_head()


def test_0003_accepts_override_source_and_still_rejects_others(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    with sqlite3.connect(db_path) as conn:
        _insert_event(conn, 1, "example.org", "other", "override")  # now allowed
        for n, bad in enumerate(("ai", "OVERRIDE", ""), start=2):
            with pytest.raises(sqlite3.IntegrityError):
                _insert_event(conn, n, "example.org", "other", bad)


def test_override_table_constraints(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    with sqlite3.connect(db_path) as conn:
        cols = {r[1] for r in conn.execute("PRAGMA table_info(domain_classification_overrides)")}
        assert cols == {"domain", "category", "created_at", "updated_at"}

        def insert(domain, category="learning"):
            conn.execute(
                "INSERT INTO domain_classification_overrides VALUES (?, ?, ?, ?)",
                (domain, category, ROW_TS, ROW_TS),
            )

        insert("example.org")
        for domain, category in (
            ("example.org", "other"),  # duplicate domain
            ("EXAMPLE.org", "other"),  # not normalized (lowercase enforced by the database too)
            ("a.example.org", "gaming"),  # invalid category
            ("", "other"),  # empty domain
            ("x" * 254, "other"),  # too long
        ):
            with pytest.raises(sqlite3.IntegrityError):
                insert(domain, category)


def test_downgrade_0003_keeps_manual_decisions_and_drops_only_the_override_table(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    with sqlite3.connect(db_path) as conn:
        _insert_event(conn, 1, "netflix.com", "research", "override")
        _insert_event(conn, 2, "netflix.com", "other", "user")
        _insert_event(conn, 3, "khanacademy.org", "learning", "rule")
        conn.execute("INSERT INTO domain_classification_overrides VALUES ('netflix.com','research',?,?)", (ROW_TS, ROW_TS))

    result = alembic(db_path, "downgrade", "0002")
    assert result.returncode == 0, result.stderr
    assert "domain_classification_overrides" not in tables(db_path)
    with sqlite3.connect(db_path) as conn:
        rows = dict(conn.execute("SELECT id, classification_source FROM activity_events"))
        assert rows == {"id1": "user", "id2": "user", "id3": "rule"}  # nothing lost, nothing rejected
        assert conn.execute("SELECT count(*) FROM activity_events").fetchone()[0] == 3
        with pytest.raises(sqlite3.IntegrityError):  # the narrower CHECK is back
            _insert_event(conn, 4, "example.org", "other", "override")

    assert alembic(db_path, "upgrade", "head").returncode == 0  # and forward again
# ---------- AI Supervisor: source documents (ai01) ----------

def test_ai01_upgrade_preserves_existing_data_and_creates_fts(db_path):
    assert alembic(db_path, "upgrade", "0003").returncode == 0
    with sqlite3.connect(db_path) as conn:
        conn.execute(
            "INSERT INTO goals (id, title, category, priority, status, created_at, updated_at) "
            "VALUES ('g1', 't', 'english', 2, 'active', '2026-01-01 00:00:00', '2026-01-01 00:00:00')"
        )
    assert "source_documents" not in tables(db_path)
    result = alembic(db_path, "upgrade", "ai01")
    assert result.returncode == 0, result.stderr
    assert {"source_documents", "document_chunks", "document_chunks_fts"} <= tables(db_path)
    with sqlite3.connect(db_path) as conn:
        assert conn.execute("SELECT count(*) FROM goals").fetchone()[0] == 1
        conn.execute("INSERT INTO document_chunks_fts (text, chunk_id, source_id) VALUES ('alpha beta', 'c', 's')")
        assert conn.execute("SELECT chunk_id FROM document_chunks_fts WHERE document_chunks_fts MATCH 'beta'").fetchone()[0] == "c"


def test_ai01_downgrade_removes_only_ai_tables(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    assert alembic(db_path, "downgrade", "0003").returncode == 0
    t = tables(db_path)
    assert not {"source_documents", "document_chunks", "document_chunks_fts"} & t
    assert {"goals", "activity_events", "domain_classification_overrides"} <= t


def test_source_constraints_and_cascade_enforced(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    ts = "2026-12-22 09:00:00"
    with sqlite3.connect(db_path) as conn:
        conn.execute("PRAGMA foreign_keys=ON")

        def insert(**kw):
            row = dict(id="s1", title="t", original_filename="f.pdf", media_type="application/pdf",
                       size_bytes=1, content_sha256="h1", storage_name="x.bin", status="pending",
                       processing_attempts=0, chunk_count=0, created_at=ts, updated_at=ts)
            row.update(kw)
            conn.execute(f"INSERT INTO source_documents ({', '.join(row)}) VALUES ({', '.join('?' for _ in row)})", list(row.values()))

        insert()
        for bad in (dict(id="b1", content_sha256="h2", status="done"), dict(id="b2", content_sha256="h1"),
                    dict(id="b3", content_sha256="h3", title=""), dict(id="b4", content_sha256="h4", size_bytes=-1)):
            with pytest.raises(sqlite3.IntegrityError):
                insert(**bad)
        conn.execute("INSERT INTO document_chunks (id, source_id, chunk_index, text, created_at) VALUES ('c1','s1',0,'t',?)", (ts,))
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO document_chunks (id, source_id, chunk_index, text, created_at) VALUES ('c2','s1',0,'t',?)", (ts,))
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO document_chunks (id, source_id, chunk_index, text, created_at) VALUES ('c3','nope',0,'t',?)", (ts,))
        conn.execute("DELETE FROM source_documents WHERE id='s1'")
        assert conn.execute("SELECT count(*) FROM document_chunks").fetchone()[0] == 0


# ---------- AI Supervisor: conversations (ai02) ----------

def test_conversation_constraints_and_cascade_enforced(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    ts = "2026-12-22 09:00:00"
    with sqlite3.connect(db_path) as conn:
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("INSERT INTO conversations (id, created_at, updated_at) VALUES ('c1', ?, ?)", (ts, ts))

        def msg(id, seq=1, role="user", conv="c1", grounding=None):
            conn.execute(
                "INSERT INTO conversation_messages (id, conversation_id, seq, role, content, grounding, created_at) "
                "VALUES (?, ?, ?, ?, 'x', ?, ?)", (id, conv, seq, role, grounding, ts))

        msg("m1")
        for bad in (dict(id="b1"), dict(id="b2", seq=0), dict(id="b3", seq=2, role="system"),
                    dict(id="b4", seq=2, conv="missing"), dict(id="b5", seq=2, grounding="web")):
            with pytest.raises(sqlite3.IntegrityError):
                msg(**bad)
        conn.execute("DELETE FROM conversations WHERE id='c1'")
        assert conn.execute("SELECT count(*) FROM conversation_messages").fetchone()[0] == 0


def test_ai02_downgrade_keeps_sources(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    assert alembic(db_path, "downgrade", "ai01").returncode == 0
    t = tables(db_path)
    assert "conversations" not in t and "source_documents" in t


# ---------- AI Supervisor: recommendations (ai03) ----------

def test_recommendation_constraints_and_set_null(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    ts = "2026-12-22 09:00:00"
    with sqlite3.connect(db_path) as conn:
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("INSERT INTO conversations (id, created_at, updated_at) VALUES ('c1', ?, ?)", (ts, ts))

        def rec(id, kind="study", status="pending", title="t", conv="c1"):
            conn.execute(
                "INSERT INTO recommendations (id, kind, title, rationale, status, conversation_id, created_at, updated_at) "
                "VALUES (?, ?, ?, 'r', ?, ?, ?, ?)", (id, kind, title, status, conv, ts, ts))

        rec("r1")
        for status in ("accepted", "edited", "rejected", "expired", "completed"):
            rec(f"ok-{status}", status=status)
        for bad in (dict(id="b1", status="dismissed"), dict(id="b2", kind="chat"), dict(id="b3", title=""),
                    dict(id="b4", conv="missing")):
            with pytest.raises(sqlite3.IntegrityError):
                rec(**bad)
        conn.execute("DELETE FROM conversations WHERE id='c1'")
        assert conn.execute("SELECT conversation_id FROM recommendations WHERE id='r1'").fetchone()[0] is None


def test_ai03_downgrade_chain(db_path):
    assert alembic(db_path, "upgrade", "head").returncode == 0
    assert alembic(db_path, "downgrade", "ai02").returncode == 0
    assert "recommendations" not in tables(db_path) and "conversations" in tables(db_path)
