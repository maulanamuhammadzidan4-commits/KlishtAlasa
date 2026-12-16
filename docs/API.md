# KlishtAlasa --- API Contract Baseline

**Status:** Proposed REST contract \| **Version:** 0.1 \| **Date:**
2026-12-15

## 1. Purpose

This document provides the initial shared API baseline for frontend,
backend, and browser extension work. It is not a generated OpenAPI
specification and does not imply endpoints already exist. FastAPI
schemas and generated OpenAPI become the implementation source of truth.

## 2. Conventions

-   Base path: `/api/v1`
-   Transport: HTTP + JSON
-   Content type: `application/json`
-   IDs: UUID strings
-   Timestamps: ISO-8601 UTC, e.g. `2026-12-15T10:30:00Z`
-   List endpoints: bounded pagination. Initial recommendation:
    `limit` + `offset`.
-   Pydantic request/response schemas; do not expose ORM models
    directly.
-   Keep error format consistent.

Success example:

``` json
{
  "data": {
    "id": "uuid",
    "title": "Prepare algebra"
  }
}
```

List example:

``` json
{
  "data": [],
  "meta": {
    "limit": 50,
    "offset": 0,
    "total": 0
  }
}
```

Error example:

``` json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request is invalid.",
    "details": [
      {"field": "title", "issue": "Field is required."}
    ],
    "request_id": "optional-id"
  }
}
```

Recommended HTTP status codes:

  Code   Meaning
  ------ ------------------------------------
  200    Successful read/update/action
  201    Resource created
  204    Successful delete, no body
  400    Invalid domain operation
  401    Missing/invalid authentication
  403    Authenticated but not permitted
  404    Resource not found
  409    Conflict/state transition conflict
  413    Request body too large (activity ingestion)
  422    Request validation failure
  429    Rate limit exceeded
  500    Unexpected server error
  503    Feature not configured (extension ingestion)

Never expose stack traces, secrets, local file paths, or database
internals in client-facing errors.

## 3. Proposed endpoint inventory

### Health and status

  Method   Path               Purpose
  -------- ------------------ ------------------------------
  GET      `/api/v1/health`   Process health (no database access)
  GET      `/api/v1/status`   Readiness and feature status

### Goals

  Method   Path                                Purpose
  -------- ----------------------------------- ------------------------------------
  GET      `/api/v1/goals`                     List/filter by category and status
  POST     `/api/v1/goals`                     Create
  GET      `/api/v1/goals/{goal_id}`           Read
  PATCH    `/api/v1/goals/{goal_id}`           Update
  POST     `/api/v1/goals/{goal_id}/archive`   Archive

Create example:

``` json
{
  "title": "Improve mathematics",
  "description": "Prepare for the MEXT examination.",
  "category": "mathematics",
  "parent_goal_id": null,
  "priority": 2,
  "target_date": "2027-06-30"
}
```

Validate category and parent references. AI suggestions must use
recommendation/approval flow and must not silently mutate goals.

#### Goals: implemented behaviour (backend v0.2)

- **Fields:** `id` (UUID), `title` (required, trimmed, 1--120 chars),
  `description` (optional, max 2000), `category` (`mathematics`,
  `english`, `japanese`, `academic`, `discipline`), `parent_goal_id`
  (optional UUID), `priority` (integer 1--3, default `2` when omitted),
  `status` (`active`, `completed`, `archived`; always `active` on
  create), `target_date` (optional `YYYY-MM-DD`), `created_at` and
  `updated_at` (UTC, ISO-8601 with `Z`).
- **Responses:** single goal `{"data": {...}}`; list
  `{"data": [...], "meta": {"limit", "offset", "total"}}`. `POST`
  returns `201`.
- **List:** optional `category` and `status` filters (no default status
  filter: archived goals are included unless filtered). `limit`
  1--100 (default 50), `offset` >= 0. Order: newest `created_at` first,
  `id` as tiebreaker.
- **PATCH:** omitted fields are unchanged. `description`,
  `parent_goal_id` and `target_date` accept `null` to clear; `title`,
  `category`, `priority` and `status` cannot be `null`. An empty body
  or unknown/immutable fields (`id`, `created_at`, ...) return `422`.
- **Archive:** `POST .../archive` sets `status` to `archived` and
  returns the goal. Archiving an already archived goal returns `409`.
  Goals are never deleted; no delete endpoint exists.
- **Hierarchy errors:** nonexistent parent -> `422` (`VALIDATION_ERROR`,
  field `parent_goal_id`); a goal as its own parent, or any change that
  creates a cycle -> `400` (`INVALID_OPERATION`).
- **Error codes in use:** `VALIDATION_ERROR` (422), `INVALID_OPERATION`
  (400), `NOT_FOUND` (404), `METHOD_NOT_ALLOWED` (405), `CONFLICT`
  (409), `INTERNAL_ERROR` (500).
- **CORS:** only origins in `KLISHTALASA_CORS_ALLOWED_ORIGINS`
  (default `http://127.0.0.1:5173`); no wildcard, no credentials. CORS
  is a browser safeguard and is not authentication.

### Tasks

  Method   Path                                 Purpose
  -------- ------------------------------------ -------------
  GET      `/api/v1/tasks`                      List/filter
  POST     `/api/v1/tasks`                      Create
  GET      `/api/v1/tasks/{task_id}`            Read
  PATCH    `/api/v1/tasks/{task_id}`            Update
  POST     `/api/v1/tasks/{task_id}/complete`   Complete

Validate goal references and scheduled interval ordering.

### Browser activity

  ---------------------------------------------------------------------------------------------------
  Method                  Path                                                Purpose
  ----------------------- --------------------------------------------------- -----------------------
  POST                    `/api/v1/extension/activity-events`                 Ingest browser event
                                                                              batch

  GET                     `/api/v1/activities`                                Query activity history

  GET                     `/api/v1/activities/summary`                        Aggregated summary

  PATCH                   `/api/v1/activities/{activity_id}/classification`   Correct classification
  ---------------------------------------------------------------------------------------------------

#### Browser activity: implemented behaviour (backend v0.3)

Observed **foreground browser time** only: one event is one completed
interval in which a domain's tab was active in a focused window. The
extension detects tab/window changes; the backend receives finished
intervals. Duration is an *observation*, not proof of attention or effective
study. No idle detection and no desktop-wide monitoring.

**Privacy.** Only `browser`, `domain`, start/end timestamps, duration,
category and classification source are stored. Full URLs, query strings,
page titles, page content, credentials, messages, keystrokes, screenshots and
clipboard data have no field in the API or database. Request bodies use
`extra="forbid"`, so a client sending `url` or `title` gets `422` and nothing
is stored.

##### `POST /api/v1/extension/activity-events` (extension auth required)

Request (max 100 events, body max 64 KiB):

``` json
{
  "events": [
    {
      "event_id": "0b6f6f0e-5d6f-4a53-9a43-0a5a3f7b6c11",
      "browser": "firefox",
      "domain": "khanacademy.org",
      "started_at": "2026-12-16T09:00:00Z",
      "ended_at": "2026-12-16T09:12:00Z"
    }
  ]
}
```

Response `200`:

``` json
{ "data": { "received": 1, "accepted": 1, "duplicates": 0 } }
```

Validation (any failure rejects the **whole** batch with `422`, nothing is
stored):

- `events`: 1--100 items (empty batch -> `422`; 101 -> `422`).
- `event_id`: valid UUID.
- `browser`: lowercase identifier `^[a-z][a-z0-9-]{1,31}$` (e.g. `firefox`,
  `chrome`); trimmed and lowercased.
- `domain`: bare hostname only. Trimmed, lowercased, one trailing dot
  removed, IDN converted to punycode. Rejected: scheme, port, path, query,
  userinfo, whitespace, single-label names such as `localhost`, IP
  addresses, labels over 63 chars, total over 253 chars. `www.` is **not**
  stripped.
- `started_at`, `ended_at`: ISO-8601 **strings with a timezone offset**
  (naive, numeric and non-string values -> `422`). Stored as UTC.
- `ended_at` must be after `started_at`; an interval longer than 24 hours is
  rejected as implausible (extension should split sessions).
- `duration_seconds` is **not accepted**. The backend computes
  `floor(ended_at - started_at)` in whole seconds.
- Unknown fields (including `url`, `title`, `duration_seconds`) -> `422`.

Idempotency (`event_id` is the idempotency key):

- Same `event_id` and same payload (`browser`, `domain`, `started_at`,
  `ended_at`, compared after normalization) -> counted in `duplicates`, no
  new row, no change. Safe to retry any batch.
- Same `event_id` with a **different** payload -> `409 CONFLICT` for the whole
  batch; nothing is stored, the stored event is unchanged. The error `details`
  name the offending index, e.g. `events.0.event_id`.
- The same `event_id` repeated inside one batch follows the same rules.
- A user's manual classification correction does not make a later identical
  retry a conflict, and the retry never overwrites the correction.
- Because batches are atomic, the extension must drop events that are
  permanently invalid (`422`) instead of retrying them forever, or one bad
  event will block the rest of its batch.

Errors: `401` missing/invalid token, `403` host/origin not allowed, `409`
conflict, `413` body too large, `422` validation, `503` ingestion not
configured (no token set).

##### `GET /api/v1/activities`

Query: `start_at`, `end_at` (timezone-aware ISO-8601; both optional),
`category`, `domain` (exact match after normalization), `limit` (1--100,
default 50), `offset` (>= 0, default 0). Events are attributed to a period by
their **start** time: `start_at <= started_at < end_at` (no clipping of events
that cross the boundary). `end_at <= start_at` -> `422`. Order:
`started_at` descending, `id` ascending as tie-breaker. Standard list
envelope:

``` json
{
  "data": [
    {
      "id": "7d0c8c0e-9a53-4b64-8d0e-6a1b7a0d3c11",
      "event_id": "0b6f6f0e-5d6f-4a53-9a43-0a5a3f7b6c11",
      "source": "browser",
      "browser": "firefox",
      "domain": "khanacademy.org",
      "started_at": "2026-12-16T09:00:00Z",
      "ended_at": "2026-12-16T09:12:00Z",
      "duration_seconds": 720,
      "category": "learning",
      "classification_source": "rule",
      "created_at": "2026-12-16T09:12:05.123456Z"
    }
  ],
  "meta": { "limit": 50, "offset": 0, "total": 1 }
}
```

##### `GET /api/v1/activities/summary`

Query: `start_at`, `end_at` (**both required**, timezone-aware, `end_at` after
`start_at`), `domain_limit` (1--100, default 20). Same period semantics as the
list. All timestamps in the response are UTC.

``` json
{
  "data": {
    "period": { "start_at": "2026-12-16T00:00:00Z", "end_at": "2026-12-17T00:00:00Z" },
    "total_observed_duration_seconds": 3960,
    "event_count": 5,
    "by_category": [
      { "category": "learning", "duration_seconds": 2700, "event_count": 3 },
      { "category": "research", "duration_seconds": 0, "event_count": 0 }
    ],
    "by_domain": [
      { "domain": "khanacademy.org", "duration_seconds": 2100, "event_count": 2 }
    ],
    "domain_count": 4
  }
}
```

`by_category` always lists all six categories (zeros included).
`by_domain` is sorted by duration descending then domain, truncated to
`domain_limit`; `domain_count` is the total number of distinct domains.
`period` echoes the requested range converted to UTC. The summary is computed
on request (no caching). "Observed duration" is foreground browser time, not
effective study time.

##### `PATCH /api/v1/activities/{activity_id}/classification`

Body `{"category": "learning"}` (one of `learning`, `research`,
`entertainment`, `communication`, `other`, `unclassified`; no other fields
allowed). Sets `classification_source` to `user` and returns the updated
activity as `{"data": {...}}`. Errors: `404` unknown activity, `422`
invalid category/body/ID. The correction applies to **that one event only**;
other events of the same domain, past or future, are not changed.

##### Classification

Deterministic, domain-based, no AI. A domain matches a rule if it equals a
rule domain or is a subdomain of it (longest match wins; `notkhanacademy.org`
does not match `khanacademy.org`). Match -> category from the rule,
`classification_source` `rule`. No match -> `unclassified` with source
`unknown`. The rules live in `app/services/classification.py`
(`DOMAIN_RULES`): a deliberately small list of single-purpose sites. Limits:
domain-level only (paths are never stored, so multi-purpose sites such as
video or social platforms are left `unclassified`); `other` is only ever set
by the user; changing a rule does not reclassify stored events; the user's
corrections are not turned into rules.

##### Extension authentication

Ingestion is privileged. CORS is not authentication and is unchanged.

1. Generate a secret (>= 32 characters) and set it on the backend:
   `python -c "import secrets; print(secrets.token_urlsafe(32))"` ->
   `KLISHTALASA_EXTENSION_TOKEN=<secret>` in the environment or `.env`.
   A shorter value stops the app at startup; unset or blank disables
   ingestion (`503`, never open).
2. The extension stores the same secret in its own extension storage (entered
   once in its options page) and sends it on every request:
   `Authorization: Bearer <secret>`.
3. Server checks, in order: token configured (`503`); `Host` header is in
   `KLISHTALASA_EXTENSION_ALLOWED_HOSTS` (default `127.0.0.1`, `localhost`,
   `[::1]`) -> else `403` (DNS-rebinding protection); `Origin`, if present, is
   in `KLISHTALASA_EXTENSION_ALLOWED_ORIGINS` (default empty; e.g.
   `["moz-extension://<extension-uuid>"]`) -> else `403`, so ordinary web pages
   and the frontend origin cannot call it even with a leaked token; bearer
   token compared in constant time -> else `401` with
   `WWW-Authenticate: Bearer`.
4. The token is never logged, never returned and is hidden from settings
   `repr`.

The extension is expected to run its requests from its background context
(host permission for `http://127.0.0.1:8000/*`); the backend must stay bound
to loopback.

Known limitations: manual token copy (no pairing flow yet); one shared secret
with no rotation or revocation besides changing the env var and restarting;
no rate limiting; the user-facing endpoints (`GET /activities`, `/summary`,
`PATCH .../classification`) have no authentication yet, as with Goals, and
rely on loopback binding. Smallest safe follow-up: a pairing endpoint that
issues a per-install token (stored hashed) after explicit user approval in the
web UI, plus a user session for the user-facing endpoints.

### Achievements

  Method   Path                                      Purpose
  -------- ----------------------------------------- ---------
  GET      `/api/v1/achievements`                    List
  POST     `/api/v1/achievements`                    Record
  GET      `/api/v1/achievements/{achievement_id}`   Read
  PATCH    `/api/v1/achievements/{achievement_id}`   Edit
  DELETE   `/api/v1/achievements/{achievement_id}`   Delete

Example:

``` json
{
  "category": "mathematics",
  "title": "Completed quadratic equations practice",
  "description": "Solved a practice set.",
  "quantity": 20,
  "unit": "questions",
  "score": 16,
  "score_max": 20,
  "achieved_at": "2026-12-15T10:00:00Z"
}
```

### Learning topics and knowledge verification

  -----------------------------------------------------------------------------------------------
  Method                  Path                                            Purpose
  ----------------------- ----------------------------------------------- -----------------------
  GET                     `/api/v1/learning-topics`                       List

  POST                    `/api/v1/learning-topics`                       Create

  POST                    `/api/v1/assessments`                           Generate assessment for
                                                                          supplied topic

  GET                     `/api/v1/assessments/{assessment_id}`           Read

  POST                    `/api/v1/assessments/{assessment_id}/answers`   Submit answers

  POST                    `/api/v1/assessments/{assessment_id}/submit`    Finalize/evaluate
  -----------------------------------------------------------------------------------------------

Questions must be grounded in the selected user-provided topic/material.
Validate AI output before saving. Do not claim one short quiz proves
mastery.

### Policies and restriction engine

  ----------------------------------------------------------------------------------------
  Method                  Path                                     Purpose
  ----------------------- ---------------------------------------- -----------------------
  GET                     `/api/v1/policies`                       List

  POST                    `/api/v1/policies`                       Create draft

  GET                     `/api/v1/policies/{policy_id}`           Read

  PATCH                   `/api/v1/policies/{policy_id}`           Edit

  POST                    `/api/v1/policies/{policy_id}/approve`   User approval

  POST                    `/api/v1/policies/{policy_id}/pause`     Pause

  POST                    `/api/v1/policies/{policy_id}/resume`    Resume

  GET                     `/api/v1/extension/policies`             Fetch applicable
                                                                   approved policies
  ----------------------------------------------------------------------------------------

Only approved active policies may be distributed for enforcement. Every
transition is authorized and audited. An AI suggestion is never
automatically activated.

### AI Supervisor and recommendations

  --------------------------------------------------------------------------------------------------------
  Method                  Path                                                     Purpose
  ----------------------- -------------------------------------------------------- -----------------------
  POST                    `/api/v1/supervisor/evaluations`                         Evaluate a period

  GET                     `/api/v1/supervisor/evaluations/{evaluation_id}`         Read evaluation

  GET                     `/api/v1/recommendations`                                List recommendations

  POST                    `/api/v1/recommendations/{recommendation_id}/decision`   Accept/edit/reject
  --------------------------------------------------------------------------------------------------------

Decision example:

``` json
{
  "decision": "accepted",
  "edited_payload": null
}
```

Allowed decisions: `accepted`, `edited`, `rejected`. Accepted
recommendations must map to explicit validated backend operations. Never
execute arbitrary AI-generated code or commands.

### Reports

  Method   Path                                   Purpose
  -------- -------------------------------------- -------------------------
  POST     `/api/v1/reports/generate`             Generate for a period
  GET      `/api/v1/reports`                      List
  GET      `/api/v1/reports/{report_id}`          Read report
  GET      `/api/v1/reports/{report_id}/export`   Export Markdown or JSON

Reports must distinguish observed Activity, manually recorded
Achievement, and Knowledge assessment evidence.

## 4. Extension communication security

The extension uses local HTTP. Native Messaging is not required for MVP.
Before implementation, define: - Extension pairing/identity with the
local backend. - Which endpoints require extension identity vs user
session. - Loopback-only binding. - Host/Origin validation and
DNS-rebinding protections. - Authentication for privileged operations
and token lifecycle. - CSRF handling if cookies are used. - Request size
limits and safe logging.

CORS is not authentication. Do not expose privileged endpoints to
arbitrary local web pages.

## 5. Authorization rules

-   Backend validates every privileged request.
-   Frontend visibility is not authorization.
-   Extension receives only applicable approved policies.
-   AI cannot grant itself permissions.
-   Cross-workspace/resource access follows explicit grants.
-   Deny by default if permission is absent, expired, invalid, or
    revoked.

The exact local auth/pairing protocol is still an implementation
decision; an interim shared-token mechanism exists for extension ingestion
only (see Browser activity).

## 6. Contract ownership and change control

-   Claude: backend routes, schemas, validation, generated OpenAPI.
-   Antigravity + GitHub Copilot: frontend consumption of the agreed
    contract.
-   ChatGPT: contract review, coordination, and documentation.
-   Breaking changes must update this document and be communicated
    before dependent implementation.

Recommendation: generate or derive TypeScript API types from OpenAPI
once schemas stabilize. The generator/tool is not yet selected.

## 7. Tests

-   Request/response schema validation.
-   Authorization tests for protected operations.
-   Idempotency and retry tests for activity ingestion.
-   Invalid timestamp/duration/domain tests.
-   Policy approval and state-transition tests.
-   Malformed AI output tests.
-   Markdown/JSON export tests.
-   OpenAPI generation check.
-   Integration test from extension-shaped payload to persisted
    activity.

## 8. Open decisions

Exact auth/pairing protocol; pagination convention; final enum values;
open-tab event reconciliation; summary caching; assessment
schema/scoring; report sync/async behavior; extension policy
response/versioning; and whether a demonstrated use case requires
WebSocket (default: REST and refetch/polling).

## 9. Acceptance criteria

-   OpenAPI is generated from implemented FastAPI schemas.
-   Frontend and extension use documented endpoints only.
-   Error shape is consistent.
-   All writes validate payload and authorization.
-   Activity ingestion is retry-safe.
-   Important AI recommendations require user decision.
-   API never exposes secrets or internal ORM models.
