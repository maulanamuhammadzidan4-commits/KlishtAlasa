"""SQLAlchemy 2.x engine, session factory, and declarative base."""

from collections.abc import Iterator
from pathlib import Path

from sqlalchemy import Engine, MetaData, create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings


# Deterministic constraint names keep Alembic migrations (including SQLite
# batch operations) reproducible.
NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """Declarative base for all ORM models (also used as Alembic metadata)."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


def create_db_engine(database_url: str, echo: bool = False) -> Engine:
    """Build an engine for ``database_url``.

    SQLite-specific behaviour (foreign-key enforcement, thread flag, parent
    directory creation) is applied only for SQLite URLs, so the database
    backend can be replaced via configuration alone.
    """
    url = make_url(database_url)
    is_sqlite = url.get_backend_name() == "sqlite"
    connect_args: dict = {}

    if is_sqlite:
        connect_args["check_same_thread"] = False
        db_path = url.database
        if db_path and db_path != ":memory:" and not db_path.startswith("file:"):
            Path(db_path).expanduser().parent.mkdir(parents=True, exist_ok=True)

    engine = create_engine(url, echo=echo, connect_args=connect_args)

    if is_sqlite:

        @event.listens_for(engine, "connect")
        def _enable_sqlite_foreign_keys(dbapi_connection, _record) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


_settings = get_settings()
engine: Engine = create_db_engine(_settings.database_url, _settings.database_echo)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    """FastAPI dependency yielding a request-scoped session."""
    with SessionLocal() as session:
        yield session


def get_session_factory() -> "sessionmaker[Session]":
    """FastAPI dependency returning the session factory (for background tasks).

    Tests override this together with ``get_db`` so background work uses the
    isolated test database.
    """
    return SessionLocal
