# KlishtAlasa API (backend)

FastAPI + SQLAlchemy 2.x + Alembic + Pydantic v2 + SQLite. Local-first, single-user.
Baseline docs: `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/API.md`, `docs/ROADMAP.md`.

Status: Goal Management, Activity Monitor, AI sources, conversations,
recommendations, and provider adapters are implemented. Core endpoints include:

| Method | Path |
|---|---|
| GET | `/api/v1/health` |
| GET, POST | `/api/v1/goals` |
| GET, PATCH | `/api/v1/goals/{goal_id}` |
| POST | `/api/v1/goals/{goal_id}/archive` |
| POST | `/api/v1/extension/activity-events` (extension token required) |
| GET | `/api/v1/activities`, `/api/v1/activities/summary` |
| PATCH | `/api/v1/activities/{activity_id}/classification` |
| POST, GET | `/api/v1/sources`, `/api/v1/conversations` |
| GET, POST, PATCH | `/api/v1/recommendations` |

Behaviour details and error codes: `docs/API.md` (Goals). Activity Monitor backend: see `docs/API.md` (Browser activity). Tasks and
user authentication are not implemented yet. AI provider use requires explicit
local configuration.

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

The policy API is a local-first, single-user MVP and policy write endpoints do not
implement per-user authentication or authorization. Do not bind Uvicorn to
`0.0.0.0`, expose port 8000 through a firewall/NAT tunnel, or deploy this API
as a shared/multi-user service. CORS is a browser-origin safeguard, not
authentication. For the extension endpoints, a separately configured bearer token,
loopback Host allowlist, and Origin allowlist remain required.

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

Current revisions: `0001` creates the `goals` table. To start from a fresh database, delete the
SQLite file (default `data/klishtalasa.db`) and run `alembic upgrade head`. `alembic check`
verifies that models and migrations agree.

## CORS (frontend)

Only origins listed in `KLISHTALASA_CORS_ALLOWED_ORIGINS` (JSON list, default
`["http://127.0.0.1:5173"]`) may call the API from a browser. `*` is rejected at startup. Note
that `http://localhost:5173` is a different origin from `http://127.0.0.1:5173`; add it
explicitly only if you serve the frontend from it. CORS is not authentication.

## Layout

```
app/
  main.py        FastAPI app factory
  core/          Settings, error envelope handlers
  api/           Routers (health, goals)
  schemas/       Pydantic request/response schemas and envelopes
  models/        ORM models (Goal)
  services/      Business logic (goals)
  db/session.py  Engine, session factory, declarative Base, SQLite FK pragma
alembic/         Migration environment
tests/           Pytest suite
```
