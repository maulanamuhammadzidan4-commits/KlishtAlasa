from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import text

from app.db.session import Base, SessionLocal, create_db_engine

API_ROOT = Path(__file__).resolve().parents[1]


def test_session_executes_query():
    with SessionLocal() as session:
        assert session.execute(text("SELECT 1")).scalar() == 1


def test_sqlite_foreign_keys_enabled(tmp_path):
    engine = create_db_engine(f"sqlite:///{tmp_path / 'fk.db'}")
    with engine.connect() as conn:
        assert conn.execute(text("PRAGMA foreign_keys")).scalar() == 1


def test_alembic_config_loads():
    cfg = Config(str(API_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_ROOT / "alembic"))
    ScriptDirectory.from_config(cfg)  # raises if misconfigured
    assert Base.metadata is not None
