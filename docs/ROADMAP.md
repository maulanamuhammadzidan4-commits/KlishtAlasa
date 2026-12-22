# KlishtAlasa --- MVP Development Roadmap

**Status:** MVP in progress; AI Supervisor integration complete \| **Version:** 0.1 \| **Date:** 2026-12-22

## 1. Delivery goal

Deliver a usable local-first website and browser extension for MEXT
preparation: goal management, browser activity observation,
user-approved restrictions, progress evidence, AI-assisted evaluation,
and weekly reporting.

Prioritize an end-to-end working MVP, not maximum feature count.

## 2. Scope

**In scope:** website-first UI; browser-only monitoring; FastAPI +
SQLite backend; goals/tasks; manual achievements; activity summaries;
single-AI Supervisor/provider abstraction; topic-grounded knowledge
verification; user-approved browser restrictions; weekly Markdown/JSON
reports; privacy and monitoring controls.

**Deferred:** desktop app and desktop-wide monitoring; idle detection;
Android; multi-device sync; External AI API as a requirement; automatic
ChatGPT integration; Multi-Agent; advanced persona assets;
Redis/Celery/Docker/Kubernetes/microservices; unnecessary WebSockets.

## 3. Milestones

### M0 --- Repository and development foundation

**Goal:** reproducible local development setup.\
**Owners:** Claude (backend/extension scaffold); Antigravity (frontend
scaffold after structure agreement); ChatGPT coordinates.

Tasks: - Agree directory structure and package managers. - Add docs and
root README. - Scaffold React/TypeScript/Vite frontend. - Scaffold
FastAPI backend. - Configure SQLite, SQLAlchemy, Alembic, Pydantic
Settings. - Add Pytest and frontend test/lint/build commands. - Add
environment examples without secrets.

Acceptance: - Fresh clone follows documented setup. - Frontend
starts/builds. - Backend starts and `/api/v1/health` responds. - Empty database
migration succeeds. - No secrets are committed.

### M1 --- Core API and data contracts

**Goal:** stabilize the shared contract.\
**Owner:** Claude; ChatGPT reviews; Antigravity prepares integration.

Tasks: - Implement goal/task schemas and routes. - Implement activity
event schema and ingestion contract. - Implement achievement/topic
schemas. - Standardize errors, IDs, timestamps, pagination. - Generate
and publish OpenAPI.

Acceptance: - OpenAPI is generated. - Schemas validate valid and invalid
requests. - API tests pass. - Frontend does not need to guess response
fields.

### M2 --- Website shell and Goal Management

**Goal:** useful planning interface.\
**Owner:** Antigravity + GitHub Copilot; Claude provides API.

Tasks: - Implement approved Alasa composition and navigation. - Build
Today Activities, Reminders, To-do List, and detail panel as relevant. -
Implement goal/task CRUD and status transitions. - Connect frontend to
API. - Add loading, empty, error, and confirmation states.

Acceptance: - User can create, view, edit, complete, archive
goals/tasks. - Data persists after refresh. - Layout preserves approved
reference composition. - API errors are visible and recoverable.

### M3 --- Browser Activity Monitor

**Goal:** reliable, privacy-conscious browser observation.\
**Owner:** Claude.

Tasks: - Build WebExtensions MV3-targeted scaffold. - Validate Firefox
and Chrome separately. - Implement tab/navigation observation. - Define
start/end reconciliation and deduplication. - Define local backend
pairing/authentication. - Ingest and persist events. - Add monitoring
status/pause. - Add activity history and summary UI/API.

Acceptance: - Supported events create correctly timed records. - Retries
do not duplicate events. - No messages, credentials, keystrokes, or
screenshots are collected. - Pause stops new collection to the extent
browser APIs allow. - Disconnection is visible; monitoring is not
falsely reported as healthy. - Browser-only scope is disclosed.

### M4 --- Progress Tracker and manual achievements

**Status:** Completed. Manual achievement CRUD, period/category summaries,
progress buckets, and live frontend/backend integration are implemented and
validated with migration `pt01`.

**Goal:** capture outcomes separately from time spent.\
**Owners:** Claude (backend), Antigravity (UI).

Tasks: - Implement achievement CRUD. - Associate achievement with
category, goal, or task. - Build progress views and period/category
summaries.

Acceptance: - User can enter/edit achievements. - UI and reports do not
equate duration with mastery. - Achievement evidence remains separate
from activity records.

### M5 --- Policy & Restriction Engine

**Goal:** enforce only user-approved browser restrictions.\
**Owner:** Claude.

Tasks: - Policy draft/create/edit and validation. - Approve, pause,
resume, override. - Distribute only applicable approved policies. -
Implement supported domain-level browser restrictions. - Add audit
events and UI state.

Acceptance: - Draft/AI-suggested policy is never enforced before
approval. - Only approved active policies reach extension. -
Pause/override behavior is tested. - Failure/staleness is disclosed. -
Browser limits and bypassability are documented.

### M6 --- AI Supervisor and Knowledge Verification

**Goal:** useful AI assistance without surrendering user authority.\
**Owners:** Claude (backend); ChatGPT (review/prompts); Antigravity
(UI).

Tasks: - Define provider adapter for one AI system. - Validate practical
local AI capability on target hardware. - Define structured output
schemas. - Evaluate activity, goals, and achievements. - Generate
topic-grounded questions. - Store answers, scores, feedback. - Keep
recommendations pending until user decision.

Acceptance: - Malformed AI output is rejected. - AI cannot make
arbitrary database changes. - User can accept/edit/reject
recommendations. - Questions are based on user-provided
topics/material. - One short quiz is not definitive proof of mastery. -
External AI API is not required.

**Integration status (2026-12-22):** Backend provider adapters, source
documents, conversation storage, activity/goal context assembly, and
recommendations are implemented. The web chat integration is complete,
including Activity context selection and a default 7-day web context, safe
Markdown rendering, pending-response indicators, context switching, and
persisted conversations. Automated backend/frontend tests and manual
end-to-end verification are complete, including real AI responses. External
provider usage remains explicitly configured and optional.

### M7 --- Weekly reports and end-to-end validation

**Goal:** complete the evaluation loop.\
**Owners:** Claude (report logic); Antigravity (report UI); ChatGPT
(review).

Tasks: - Compile activity, achievement, knowledge, goal, and policy
data. - Generate weekly reports. - Export Markdown and JSON. - Add
user-controlled export. - Run end-to-end and privacy/failure tests.

Acceptance: - Weekly reports export in both formats. -
Activity/Achievement/Knowledge are distinct. - Report includes target vs
actual and evaluation caveats. - Export is user initiated. - Core flow
works from goal creation to report export.

## Remaining MVP milestones

- **M5:** implement the Policy & Restriction Engine with approval, pause,
  override, audit, and disclosure behavior.
- **M7:** implement weekly reports, Markdown/JSON export, and the remaining
  end-to-end evaluation loop.

## 4. Work ownership

  -----------------------------------------------------------------------
  Area                    Owner                   Review
  ----------------------- ----------------------- -----------------------
  Backend, database,      Claude                  ChatGPT
  business logic                                  

  Browser extension       Claude                  ChatGPT

  Frontend UI/API         Antigravity + GitHub    ChatGPT
  integration             Copilot                 

  Architecture,           ChatGPT                 User for major
  contracts, roadmap                              decisions

  External weekly         ChatGPT, manually       User
  evaluation                                      
  -----------------------------------------------------------------------

Avoid simultaneous edits to the same files. Assign file ownership per
task.

## 5. Required task brief

Every AI implementation task must include: - Goal and scope/non-goals. -
Dependencies. - Owner. - Files/modules allowed to change. - Expected
outputs. - Acceptance criteria and tests. - Required completion summary:
changed files, decisions, test results, known limitations.

Do not ask an AI to implement all modules in one large prompt. Complete
prerequisites first.

## 6. Definition of Done

A feature is complete only when implemented, integrated, tested,
error/empty states handled, privacy/security implications addressed,
docs/contracts updated, and demonstrated with evidence. A mockup,
prompt, generated file, or untested code is not a completed feature.

## 7. Main risks

  -----------------------------------------------------------------------
  Risk                                Mitigation
  ----------------------------------- -----------------------------------
  Firefox/Chrome API differences      Test separately; publish
                                      compatibility matrix

  Local bridge security               Loopback, pairing/auth, origin/host
                                      checks, backend authorization

  Activity mistaken for learning      Separate Activity, Achievement,
                                      Knowledge

  AI hallucination/invalid output     Structured output, validation, user
                                      approval

  SQLite future sync limitations      Keep data access behind SQLAlchemy;
                                      reassess only when sync is required

  MVP scope creep                     Enforce explicit exclusions and
                                      vertical milestones

  Monitoring gaps                     Disclose browser-only coverage and
                                      pause/disconnect states

  UI drift                            Review against approved Alasa
                                      references
  -----------------------------------------------------------------------

## 8. Release checklist

-   [ ] Fresh setup is repeatable and documented.
-   [ ] Backend health and migrations work.
-   [ ] Website build/navigation work.
-   [ ] Goals/tasks persist.
-   [ ] Browser events ingest and deduplicate.
-   [ ] Monitoring pause/status are visible.
-   [ ] Manual achievements persist.
-   [ ] Activity and knowledge evidence are separate.
-   [ ] Approved policies enforce within documented browser limits.
-   [ ] AI recommendations require user decisions.
-   [ ] Knowledge verification is topic-grounded.
-   [ ] Weekly Markdown and JSON exports work.
-   [ ] Privacy, retention, deletion controls are documented/tested.
-   [ ] Known limitations are disclosed.

## 9. Immediate next actions

1.  Commit the documentation baseline.
2.  Agree repository structure and bootstrap conventions.
3.  Ask Claude to implement backend/API foundation and publish OpenAPI.
4.  Ask Antigravity to scaffold the frontend shell against approved
    design and contract boundaries.
5.  Review both outputs before browser monitoring integration.

Do not begin parallel feature integration until the relevant API/data
contracts are stable.
