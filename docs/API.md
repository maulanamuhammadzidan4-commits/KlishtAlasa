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
  422    Request validation failure
  429    Rate limit exceeded
  500    Unexpected server error

Never expose stack traces, secrets, local file paths, or database
internals in client-facing errors.

## 3. Proposed endpoint inventory

### Health and status

  Method   Path               Purpose
  -------- ------------------ ------------------------------
  GET      `/health`          Process health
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

Ingestion example:

``` json
{
  "events": [
    {
      "event_id": "client-generated-uuid",
      "browser": "firefox",
      "domain": "example.org",
      "started_at": "2026-12-15T09:00:00Z",
      "ended_at": "2026-12-15T09:12:00Z",
      "duration_seconds": 720
    }
  ]
}
```

Treat `event_id` as an idempotency key. Validate payload size,
timestamps, domain, and duration. Do not ingest page content or
credentials.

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
decision.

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
