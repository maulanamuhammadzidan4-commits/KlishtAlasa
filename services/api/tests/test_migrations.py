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
    assert version == "0001"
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
