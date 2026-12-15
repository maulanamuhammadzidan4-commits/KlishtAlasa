# KlishtAlasa API (backend)

FastAPI + SQLAlchemy 2.x + Alembic + Pydantic v2 + SQLite. Local-first, single-user.
Baseline docs: `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/API.md`, `docs/ROADMAP.md`.

Status: **bootstrap only**. The only endpoint is `GET /api/v1/health`. No models or migrations yet.

## Requirements

- Python 3.11+

## Setup

Run all commands from `services/api/`.

```bash
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
cp .env.example .env               # Windows: copy .env.example .env
```

## Run

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Keep the host on `127.0.0.1` (loopback only). Then:

```bash
curl http://127.0.0.1:8000/api/v1/health
# {"data":{"status":"ok","service":"KlishtAlasa API","version":"0.1.0"}}
```

Interactive OpenAPI docs: <http://127.0.0.1:8000/docs>

## Test

```bash
pytest
```

## Configuration

Environment-driven via Pydantic Settings (`KLISHTALASA_` prefix, optional `.env`).
See `.env.example`. Changing `KLISHTALASA_DATABASE_URL` retargets both the app and Alembic;
no code change is needed. Never commit `.env` or secrets.

## Migrations (Alembic)

Alembic reads the database URL from app settings, not from `alembic.ini`.

```bash
alembic current                                        # show current revision
alembic upgrade head                                   # no-op until the first migration exists
alembic revision --autogenerate -m "describe change"   # future use, once models exist
```

Every schema change must be an Alembic migration (see `docs/DATABASE.md`).

## Layout

```
app/
  main.py        FastAPI app factory
  core/config.py Settings
  api/           Routers (health only)
  schemas/       Pydantic request/response schemas
  models/        ORM models (none yet)
  services/      Business logic (none yet)
  db/session.py  Engine, session factory, declarative Base, SQLite FK pragma
alembic/         Migration environment
tests/           Pytest suite
```
