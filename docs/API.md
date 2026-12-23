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

  GET                     `/api/v1/domain-classification-overrides`           List domain overrides

  PUT                     `/api/v1/domain-classification-overrides/{domain}`  Create or update override

  DELETE                  `/api/v1/domain-classification-overrides/{domain}`  Remove override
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
- A user's manual classification (a domain override) does not make a later
  identical retry a conflict, and the retry never overwrites it.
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
allowed). **Behaviour change (backend v0.4):** a manual classification is a
decision about the activity's **domain**. This endpoint creates or updates the
[domain override](#domain-classification-overrides) for the activity's domain,
re-classifies the domain's stored activities as described there, and returns
the addressed activity as `{"data": {...}}` with `classification_source`
`override` (previously `user`, and previously only that one event changed). The
request and response shapes are unchanged. Errors: `404` unknown activity,
`422` invalid category/body/ID.

##### Classification

Deterministic, domain-based, no AI. **Precedence:** (1) the user's domain
override, (2) a deterministic rule, (3) `unclassified`. A domain matches a rule if it equals a
rule domain or is a subdomain of it (longest match wins; `notkhanacademy.org`
does not match `khanacademy.org`). Match -> category from the rule,
`classification_source` `rule`. No match -> `unclassified` with source
`unknown`. The rules live in `app/services/classification.py`
(`DOMAIN_RULES`): a deliberately small list of single-purpose sites. Limits:
domain-level only (paths are never stored, so multi-purpose sites such as
video or social platforms are left `unclassified`); `other` is only ever set
by the user; changing a rule does not reclassify stored events. A user's
decision is stored as a domain override, never as a rule.

`classification_source` values: `rule` (deterministic rule), `unknown` (no rule
matched), `override` (domain override, a manual decision) and `user` (legacy: a
single-event correction made before domain overrides existed; no new rows get
it).

##### Domain classification overrides

A user's manual classification of a domain persists and applies to **all**
activities of that domain, stored and future. Domains are normalized exactly
like ingested domains (lowercase, trailing dot removed, IDN as punycode); a
`www.` prefix is **not** removed, so `www.example.com` and `example.com` are
different domains with separate overrides. Matching is on the exact domain (no
subdomain inheritance, unlike rules). Categories are the six existing ones;
`unclassified` is a valid override and beats a rule.

`GET /api/v1/domain-classification-overrides?limit=&offset=` (limit 1--100,
default 50, ordered by domain):

``` json
{"data": [{"domain": "netflix.com", "category": "research",
           "created_at": "2026-12-20T09:00:00Z", "updated_at": "2026-12-20T09:00:00Z"}],
 "meta": {"limit": 50, "offset": 0, "total": 1}}
```

`PUT /api/v1/domain-classification-overrides/netflix.com` with
`{"category": "research"}` -> `201` when created, `200` when updated:

``` json
{"data": {"domain": "netflix.com", "category": "research",
          "created_at": "2026-12-20T09:00:00Z", "updated_at": "2026-12-20T09:00:00Z",
          "affected_activities": 12}}
```

`DELETE /api/v1/domain-classification-overrides/netflix.com` -> `200`
`{"data": {"domain": "netflix.com", "affected_activities": 12}}`; `404 NOT_FOUND`
if the domain has no override.

Errors: `422 VALIDATION_ERROR` for an invalid domain (details field `domain`:
single-label/IP/invalid characters/too long) or invalid category/unknown body
field (details field `category` or the field name). A domain containing `/` does
not match the route (`404`). Nothing is written on error.

**Policy for stored activities (documented behaviour):**

| Action | Rows of that domain that change | Rows left untouched |
|---|---|---|
| set/update override (PUT, or PATCH of an activity) | those with source `rule`, `unknown` or `override`: category = override, source `override` | legacy `user` rows; other domains |
| delete override | those with source `override`: back to the rule result (`rule`) or `unclassified` (`unknown`) | legacy `user` rows; `rule`/`unknown` rows; other domains |
| PATCH of one activity | the addressed row is always set (a legacy `user` decision on it is replaced by this newer, explicit one), plus the domain rule above | other legacy `user` rows |

New events inherit the override at ingestion: overrides for the whole batch are
read in one query, and re-checked after the first INSERT has taken SQLite's
write lock, so an override saved while the extension delivers is never missed.
`affected_activities` counts rows matched by the policy (PUT) or reverted
(DELETE). Known limits: legacy `user` rows (pre-existing single-event
corrections) are preserved but cannot be reset as a group; they become domain
decisions only when the user acts on them; removing an override recomputes from
the rules as they are at that time.

##### Extension authentication

Ingestion is privileged. CORS is **not** authentication: it only tells a
browser which pages may read responses, and it is unchanged by this feature.
Authentication is the token plus the Host and Origin checks below.

Setup (all manual; there is no automatic pairing or token rotation):

1. **Create the secret** (>= 32 characters) and set it on the backend as
   `KLISHTALASA_EXTENSION_TOKEN` in the environment or an untracked `.env`:
   `python -c "import secrets; print(secrets.token_urlsafe(32))"`.
   A shorter value stops the app at startup; unset or blank disables
   ingestion (`503`, never open). Never commit the value.
2. **Enter the same secret in the extension** (its options page, stored in
   extension storage). The extension sends
   `Authorization: Bearer <secret>` on every request. The token is configured
   manually on both sides.
3. **Register the exact extension origin** in
   `KLISHTALASA_EXTENSION_ALLOWED_ORIGINS` (JSON list, default empty). The
   match is exact and case-sensitive; no wildcards, paths or trailing slash:

   ``` text
   KLISHTALASA_EXTENSION_ALLOWED_ORIGINS=["moz-extension://<extension-uuid>","chrome-extension://<extension-id>"]
   ```

   - Firefox: `moz-extension://<uuid>`. The UUID is generated per browser
     profile and is **not** the `browser_specific_settings.gecko.id`. Read it
     from `about:debugging#/runtime/this-firefox` ("Internal UUID") or, inside
     the extension, from `new URL(browser.runtime.getURL("")).origin`.
     Use the `origin` form: `browser.runtime.getURL("")` on its own returns
     `moz-extension://<uuid>/` **with a trailing slash**, and the backend
     allowlist requires the exact origin **without** a trailing slash
     (`moz-extension://<uuid>`). A value with a trailing slash will never
     match and requests will be rejected with `403`.
   - Chrome: `chrome-extension://<32-letter-id>`, shown on
     `chrome://extensions`. An unpacked extension's id depends on its path
     unless the manifest pins a `key`; if the id changes, update the setting.
4. **Match the extension's host permission to the API address.** The manifest
   must declare exactly the address the backend listens on, including scheme
   and port, e.g. `"host_permissions": ["http://127.0.0.1:8000/*"]`
   (`permissions` in Manifest V2). `http://localhost:8000/*` is a different
   host and must be declared separately if used, and the API Host header must
   then be in `KLISHTALASA_EXTENSION_ALLOWED_HOSTS` (default `127.0.0.1`,
   `localhost`, `[::1]`; the port is ignored).
5. **Bind the backend to loopback only**
   (`uvicorn app.main:app --host 127.0.0.1 --port 8000`). Never `0.0.0.0`.
   Loopback binding is a core part of the security model (see Security
   limitations below).

Server checks, in order: token configured (`503`); `Host` in the allowlist
(`403`, DNS-rebinding protection); `Origin`, **if present**, exactly in the
origin allowlist (`403`; an empty, `null`, malformed or unlisted value is
rejected); bearer token equal in constant time (`401`, with
`WWW-Authenticate: Bearer`). A request with **no** `Origin` header (curl,
scripts, some non-browser clients) is accepted when Host and token are valid:
the token is still mandatory, and the Origin check exists to stop other web
pages and extensions, not to replace the token. The token is never logged,
never returned and is hidden from settings `repr`.

##### Browser extensions and CORS (Firefox and Chrome)

No CORS configuration change is required for the extension, and none is made.
`allow_headers` stays `Accept, Content-Type`, the allowed origin stays the
web frontend only, and no wildcard origin or header is used.

Reasoning (from the Chrome and MDN WebExtensions cross-origin documentation):

- A request made from the extension's **background context** (Firefox
  background script / event page, Chrome MV3 service worker) to a URL covered
  by a declared host permission is not subject to CORS in either browser. The
  browser does not need `Access-Control-Allow-Origin` or
  `Access-Control-Allow-Headers: Authorization` from the server, so adding
  `Authorization` to `allow_headers` is unnecessary and is not done.
- **Content scripts are subject to CORS** (they act with the visited page's
  origin) in Chrome MV3 and Firefox MV3. A content script must therefore not
  call the backend directly. It should send a message to the background
  context, which performs the request. A direct call from a page or content
  script carries the page's `Origin`, which is rejected (`403`) even with the
  right token.
- If a future design made the extension call from a context that *is* subject
  to CORS, the minimal change would be to add `Authorization` to
  `allow_headers` **and** register the explicit extension origin for CORS. That
  is deliberately not done now, because CORS would still not authenticate
  anything.

Automated tests cover the server side (exact Firefox and Chrome origin
accept/reject, missing/empty/malformed Origin, preflight not granted to
extension origins, frontend CORS unchanged). They cannot run a real browser.
Which `Origin` value each browser attaches to a background `fetch` is
therefore confirmed by this **manual verification procedure** (run once per
browser after registering the extension):

1. Start the backend on loopback with a throwaway token (generate one
   as in the setup list; do not reuse your real token) and an empty origin allowlist. Run from `services/api/`:

   ``` bash
   KLISHTALASA_EXTENSION_TOKEN="replace-with-a-generated-token-min-32-chars" \
   KLISHTALASA_EXTENSION_ALLOWED_ORIGINS='[]' \
   uvicorn app.main:app --host 127.0.0.1 --port 8000
   ```

   Replace the placeholder with your own throwaway value of **at least 32
   characters** (a shorter token stops the app at startup); do not commit it.
2. From the extension background console (Firefox: `about:debugging` ->
   Inspect; Chrome: `chrome://extensions` -> service worker "Inspect") run
   `fetch("http://127.0.0.1:8000/api/v1/extension/activity-events", {method:"POST", headers:{"Content-Type":"application/json","Authorization":"Bearer <the same throwaway token>"}, body: JSON.stringify({events:[]})})`.
   Expect `403` if the browser attached an `Origin` (the request reached the
   server and the Origin was refused, so there is no CORS block). `422` means
   the browser sent **no** `Origin` header and the empty batch was rejected
   after authentication passed. A network or CORS error means the request
   never got a usable response. Likely causes include a host-permission
   mismatch (the manifest does not cover this exact scheme, host and port;
   see step 4 of the setup list above), the backend not running or not
   reachable on that address and port, or another connectivity problem (for
   example a firewall, a wrong port, or the request being made from a content
   script instead of the background context). Check the backend log and
   `curl http://127.0.0.1:8000/api/v1/health` first to rule out availability.
3. If you got `403`, note the `Origin` the browser sent (log the request
   headers in the backend, or try the candidate origin in the next step).
4. Register that exact origin in `KLISHTALASA_EXTENSION_ALLOWED_ORIGINS`,
   restart, repeat with a valid one-event body, and expect `200`.
5. Repeat the same call from a normal web page console
   (`https://example.org`): expect a CORS block, and no row stored.

Known limitations: manual token copy on both sides; one shared secret with no
rotation or revocation other than changing the variable and restarting; no
automatic pairing; no rate limiting. Smallest safe follow-up: a pairing
endpoint that issues a per-install token (stored hashed) after explicit user
approval in the web UI.

##### Security limitations of the user-facing endpoints

`GET /api/v1/activities`, `GET /api/v1/activities/summary` and
`PATCH /api/v1/activities/{activity_id}/classification` currently have **no
authentication**, like the Goals endpoints. They rely on the backend being
bound to loopback. Anyone or any process that can reach the loopback address
(any local program, or a web page able to issue requests to it, subject to
CORS only for *reading* responses) can read and change this data. CORS limits
which web origins may read responses in a browser; it is not authentication
and does not stop requests from being sent. A user session or local
credential for these endpoints is a required follow-up before any non-local
deployment.

##### Concurrent ingestion

`event_id` has a unique index. Two requests carrying the same `event_id` at
the same moment cannot create two rows. The loser of the race gets a unique
violation on `event_id`, its transaction is rolled back, and it retries once:
it then reports `duplicates` (identical payload) or `409` (different
payload). Only a unique violation on `event_id` is retried; any other
integrity failure (CHECK, NOT NULL, ...) is not retried, stores nothing and
surfaces as `500 INTERNAL_ERROR`. Verified by deterministic two-session race
tests and a six-thread test on SQLite. Limitation: the tests exercise SQLite
only; SQLite serializes writers, so very high concurrency may surface
"database is locked" errors as `500`, which the extension should retry like
any transient failure (retries are safe because ingestion is idempotent).

### Achievements

**Status: FINAL contract (M4), approved for implementation. Frontend may build
against it.**

Manual achievements record **outcomes the user entered themselves**: work
completed, quantities done, scores obtained. They are a separate evidence type
from browser activity duration and from knowledge mastery:

-   no achievement field or summary is derived from activity events, and no
    endpoint here reads activity data;
-   no response contains a "mastery", "progress percent" or "productivity"
    value; counts and sums describe what was *recorded*, nothing more;
-   recording an achievement never changes goals, activity data or
    classifications.

  Method   Path                                      Purpose
  -------- ----------------------------------------- ------------------------------------
  GET      `/api/v1/achievements`                    List (filters, paginated)
  POST     `/api/v1/achievements`                    Record
  GET      `/api/v1/achievements/summary`            Period/category summary
  GET      `/api/v1/achievements/{achievement_id}`   Read
  PATCH    `/api/v1/achievements/{achievement_id}`   Edit
  DELETE   `/api/v1/achievements/{achievement_id}`   Delete (permanent, user-controlled)

`/achievements/summary` is a fixed path and is matched before `{achievement_id}`.
There is no authentication (single-user app). All bodies are JSON
(`Content-Type: application/json`); all responses use the standard envelope.

#### Achievement object

``` json
{
  "id": "6f1c2e0a-8f58-4f0e-9a43-3a1d5b2c7e90",
  "goal_id": "b2c1f0de-1c3a-4d55-8a10-0e9d7c6b5a41",
  "category": "mathematics",
  "title": "Completed quadratic equations practice",
  "description": "Solved a practice set.",
  "quantity": 20.0,
  "unit": "questions",
  "score": 16.0,
  "score_max": 20.0,
  "achieved_at": "2026-12-15T10:00:00Z",
  "created_at": "2026-12-22T09:00:00Z",
  "updated_at": "2026-12-22T09:00:00Z"
}
```

| Field | JSON type | Nullable | Notes |
| ----- | --------- | -------- | ----- |
| `id` | string (UUID) | no | Server-generated, read-only |
| `goal_id` | string (UUID) | yes | Linked goal, or `null` |
| `category` | string enum | no | `mathematics`, `english`, `japanese`, `academic`, `discipline` (same values as goal categories) |
| `title` | string | no | 1–120 characters |
| `description` | string | yes | At most 2000 characters |
| `quantity` | number | yes | See numeric types |
| `unit` | string | yes | 1–30 characters |
| `score` | number | yes | See numeric types |
| `score_max` | number | yes | See numeric types |
| `achieved_at` | string (ISO 8601 datetime) | no | Always returned as UTC with a `Z` suffix |
| `created_at`, `updated_at` | string (ISO 8601 datetime) | no | Server time, UTC, read-only. `updated_at` changes on every successful PATCH |

**Numeric types.** `quantity`, `score` and `score_max` are JSON numbers, stored
as IEEE-754 doubles. They are always serialized with a decimal point, so `20`
is returned as `20.0`; clients must treat them as plain numbers and must not
rely on integer-vs-float formatting. Accepted values are finite and at most
`1000000000`; `NaN`, `Infinity`, numeric strings (`"20"`) and booleans are
rejected with 422. Summary totals are rounded to 6 decimal places.

#### Create: `POST /api/v1/achievements`

Request body (unknown fields, including `id`, `created_at` and `task_id`, are
rejected with 422). Omitted optional fields are stored as `null`.

| Field | Required | Rule |
| ----- | -------- | ---- |
| `category` | yes | One of the five categories |
| `title` | yes | Trimmed, 1–120 characters |
| `achieved_at` | yes | Must include a timezone offset; a naive datetime is 422. Must not be later than the current server time + 5 minutes. Must not be before `2000-01-01T00:00:00Z` |
| `description` | no | Trimmed, at most 2000 characters. An empty or whitespace-only string is stored as `null` |
| `goal_id` | no | UUID of an existing, non-archived goal |
| `quantity` | no | Number, `> 0`, at most `1000000000`. Requires `unit` |
| `unit` | no | Trimmed, 1–30 characters. Requires `quantity` |
| `score` | no | Number, `>= 0` and `<= score_max`. Requires `score_max` |
| `score_max` | no | Number, `> 0`, at most `1000000000`. Requires `score` |

`quantity`+`unit` and `score`+`score_max` are each all-or-nothing pairs.
`quantity` records "how much" (20 questions); `score` records a result (16 of
20). Neither is converted into the other or into time. These are the only
evidence fields: there is no URL or file field.

Time-relative rules (`achieved_at` not in the future, not before 2000) are
enforced in the application layer only. The database has **no** CHECK that
depends on the current time.

Response **201**: `{"data": <Achievement>}`.

#### Associations

-   `goal_id` is optional. A nonexistent goal is `422 VALIDATION_ERROR` with
    `details: [{"field": "goal_id", "issue": "Goal does not exist."}]`. An
    archived goal is also `422` (`"Goal is archived."`). A completed goal is
    accepted. The check runs on create and whenever `goal_id` is set to a value
    in a PATCH; an existing link to a goal archived later is kept untouched, and
    patching other fields never re-checks it.
-   The achievement's `category` is independent of the goal's category and is
    never inferred from it.
-   **`task_id` is deferred.** The data model documents a `tasks` table, but no
    task subsystem exists in the backend, and one is not invented here. Sending
    `task_id` is rejected as an unknown field (422). It will be added later by a
    migration as a nullable column without breaking this contract.
-   Deleting or archiving a goal never deletes achievements: the foreign key is
    `ON DELETE SET NULL`. Archiving a goal leaves `goal_id` as it is.

#### List: `GET /api/v1/achievements`

| Query | Default | Rule |
| ----- | ------- | ---- |
| `category` | – | One of the five categories |
| `goal_id` | – | UUID. An id that matches nothing returns an empty list (not 404) |
| `start_at` | – | Timezone-aware datetime. Inclusive lower bound on `achieved_at` |
| `end_at` | – | Timezone-aware datetime. **Exclusive** upper bound. Must be after `start_at` (422) |
| `limit` | `50` | Integer 1–100 |
| `offset` | `0` | Integer >= 0 |

`start_at`/`end_at` use the same names and half-open semantics as the activity
list. Sort order is fixed: `achieved_at` descending, then `id`, so pagination is
stable. Response **200**:

``` json
{
  "data": [ <Achievement>, ... ],
  "meta": {"limit": 50, "offset": 0, "total": 123}
}
```

`total` counts every row matching the filters, ignoring `limit`/`offset`.
Malformed values (`limit=0`, `limit=101`, bad UUID, bad enum, naive datetime)
are 422.

#### Read: `GET /api/v1/achievements/{achievement_id}`

**200** `{"data": <Achievement>}`. `404 NOT_FOUND` if it does not exist; a
malformed UUID in the path is `422`.

#### Edit: `PATCH /api/v1/achievements/{achievement_id}`

Body: any subset of `category`, `title`, `achieved_at`, `description`,
`goal_id`, `quantity`, `unit`, `score`, `score_max`. Field rules are those of
create. Unknown fields are 422. An empty body `{}` is 422.

**Null semantics.** An omitted field is unchanged. An explicit `null`:

| Field | `null` means |
| ----- | ------------ |
| `category`, `title`, `achieved_at` | Not allowed: 422 |
| `description` | Clears it |
| `goal_id` | Removes the link to the goal |
| `quantity`, `unit` | Allowed only if, after the patch, **both** are `null`. Send both as `null` to clear the quantity |
| `score`, `score_max` | Allowed only if, after the patch, **both** are `null`. Send both as `null` to clear the score |

To change a pair you may send only the changed member (for example only
`score`) because validation runs on the **merged** record: the stored values
overlaid with the fields you sent. The merged record must satisfy every create
rule (so lowering `score_max` below the stored `score`, sending `unit: null`
while `quantity` stays set, or adding `quantity` without any unit are all 422).
Nothing is changed when validation fails. `achieved_at` is re-checked against the
time rules only when it is sent. Response **200** `{"data": <Achievement>}` with
the updated object; `404` if it does not exist.

#### Delete: `DELETE /api/v1/achievements/{achievement_id}`

**204** with no body. The deletion is permanent and there is no archive state
for achievements. `404 NOT_FOUND` if it does not exist (including a repeated
delete).

#### Summary: `GET /api/v1/achievements/summary`

| Query | Required | Default | Rule |
| ----- | -------- | ------- | ---- |
| `start_at` | yes | – | Timezone-aware. Inclusive |
| `end_at` | yes | – | Timezone-aware. **Exclusive**. After `start_at`; `end_at - start_at` at most 366 days (422) |
| `category` | no | – | Restrict to one category |
| `goal_id` | no | – | UUID. Restrict to one goal; an id that matches nothing yields zeros |
| `bucket` | no | `none` | `none`, `day`, `week` (ISO weeks, Monday start), `month` |
| `timezone` | no | `UTC` | IANA name such as `Asia/Jakarta`. Used only to place achievements into buckets. Unknown name is 422 |

Response **200** `{"data": <Summary>}`:

``` json
{
  "data": {
    "basis": "manual_achievements",
    "note": "Counts and totals come only from manually recorded achievements. They are not derived from activity time and are not proof of mastery.",
    "period": {"start_at": "2026-12-01T00:00:00Z", "end_at": "2027-01-01T00:00:00Z"},
    "filters": {"category": null, "goal_id": null},
    "timezone": "UTC",
    "bucket": "week",
    "total_achievements": 7,
    "by_category": [
      {
        "category": "mathematics",
        "achievements": 4,
        "quantities": [{"unit": "questions", "total": 60.0, "entries": 3}],
        "scores": {"entries": 2, "total_score": 31.0, "total_score_max": 40.0, "score_ratio": 0.775}
      },
      {"category": "english", "achievements": 0, "quantities": [], "scores": null}
    ],
    "buckets": [
      {"start_date": "2026-11-30", "achievements": 2},
      {"start_date": "2026-12-07", "achievements": 5}
    ]
  }
}
```

| Field | Type | Meaning |
| ----- | ---- | ------- |
| `basis` | string | Always `"manual_achievements"` |
| `note` | string | Fixed disclaimer text; may be shown to the user |
| `period.start_at`, `period.end_at` | datetime (UTC) | The requested period, normalized to UTC |
| `filters.category`, `filters.goal_id` | string or null | Echo of the filters applied |
| `timezone` | string | The timezone used for buckets (echo) |
| `bucket` | string | Echo: `none`, `day`, `week` or `month` |
| `total_achievements` | integer | Rows matching period and filters |
| `by_category[].category` | string enum | |
| `by_category[].achievements` | integer | Count in that category |
| `by_category[].quantities[]` | `{unit: string, total: number, entries: integer}` | One item per distinct unit |
| `by_category[].scores` | object or null | `{entries: integer, total_score: number, total_score_max: number, score_ratio: number}` |
| `buckets` | array or null | `null` when `bucket` is `none` |
| `buckets[].start_date` | string (`YYYY-MM-DD`) | First local date of the bucket in `timezone` |
| `buckets[].achievements` | integer | Count in that bucket |

Semantics (exact, no estimation):

-   `by_category` always lists every category (zero-filled) in the fixed order
    `mathematics, english, japanese, academic, discipline`, or only the filtered
    category when `category` is given. The sum of `achievements` over
    `by_category` equals `total_achievements`.
-   `quantities` are summed **only within the same category and the same
    `unit`** (units are trimmed and compared case-sensitively). Different units
    are never added together and quantities are never converted to time or to
    scores. Items are sorted by `unit`; `entries` counts the achievements that
    contributed.
-   `scores` is `null` when no scored achievement exists. Otherwise it holds the
    sums of `score` and of `score_max` over scored achievements and
    `score_ratio = total_score / total_score_max` rounded to 4 decimals (a
    number from 0 to 1). It is a ratio of recorded results, not a mastery level.
    Achievements without a score are excluded from it, not counted as zero.
-   `buckets` is zero-filled and ascending, covering every day, ISO week or
    calendar month that overlaps the period. `start_date` is the first local date
    of the bucket (a Monday for weeks, the 1st for months). An achievement is
    placed by converting `achieved_at` to `timezone`. Only achievements inside
    the period are counted, so the first and last buckets may be partial. Buckets
    count achievements, never time.
-   Activity events are never read or joined. Adding, changing or deleting
    activity data changes no value in this response.

#### Errors

All errors use the standard envelope
`{"error": {"code": "...", "message": "...", "details": [{"field": "...", "issue": "..."}]}}`
(`details` may be omitted).

| HTTP | `error.code` | When |
| ---- | ------------ | ---- |
| 422 | `VALIDATION_ERROR` | Malformed or out-of-range body or query; unknown field; empty PATCH; pair rule violated; naive datetime; future or too-old `achieved_at`; nonexistent or archived `goal_id`; `end_at` not after `start_at`; period over 366 days; unknown `timezone`; malformed UUID in the path |
| 404 | `NOT_FOUND` | Achievement id does not exist (read, patch, delete) |

This resource has no `400`, `409` or `5xx` cases in normal operation, and no
rate limiting. A failed request never changes stored data.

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

**Implemented (M5 backend).** The binding contract (schemas, lifecycle,
errors, limits and open decisions) is
[`M5_POLICY_CONTRACT.md`](M5_POLICY_CONTRACT.md).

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

#### AI Supervisor backend (implemented, P0)

Optional external-AI capability. Goals and Activity Monitor never depend on it:
with `KLISHTALASA_AI_ENABLED=false` (the default) **no external request is ever
made** and every pre-existing endpoint behaves exactly as before.

##### Provider roles and configuration

| Role | Provider | Default model | Used for |
| ---- | -------- | ------------- | -------- |
| Chat | Groq (OpenAI-compatible Chat Completions) | `openai/gpt-oss-120b` | conversation, contextual analysis, recommendations |
| Document | Google Gemini (`generateContent`, inline data) | `gemini-3.8-flash` | PDF/image understanding, OCR-assisted extraction, summary |

| Variable | Default | Notes |
| -------- | ------- | ----- |
| `KLISHTALASA_AI_ENABLED` | `false` | Master switch |
| `GROQ_API_KEY`, `GROQ_MODEL` | unset, `openai/gpt-oss-120b` | Chat role only |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | unset, `gemini-3.8-flash` | Document role only |
| `KLISHTALASA_AI_TIMEOUT_SECONDS` | `60` | Per request |
| `KLISHTALASA_AI_MAX_RETRIES` | `2` | Timeouts, network errors, 5xx, 429 only |
| `KLISHTALASA_SOURCES_DIR` | `./data/sources` | Uploaded files; never a static/public path |
| `KLISHTALASA_MAX_UPLOAD_BYTES` | `10485760` | 10 MB |
| `KLISHTALASA_PROCESSING_STALE_SECONDS` | `300` | After this, `processing` counts as interrupted |

Each key is also accepted with the project prefix (`KLISHTALASA_GROQ_API_KEY`
etc.). Model ids are configuration, never business logic. Provider base URLs
are fixed in code, so there is no user-controlled URL and no SSRF surface. Each
adapter receives only its own key and **there is no fallback between providers**:
a missing Groq key is an error even when a Gemini key exists, and vice versa.
Keys are `SecretStr`, are sent in headers only (never URLs), and never appear in
responses, logs, errors or `repr`. Retries are bounded; `Retry-After` is honoured
only up to 5 s, otherwise the 429 is returned to the client with that header.
Whether the configured accounts and quotas actually work is **not** verified by
the test suite (it mocks all providers) and needs a separately authorized
integration test.

##### Error codes (existing envelope)

| HTTP | `error.code` | When |
| ---- | ------------ | ---- |
| 503 | `AI_DISABLED` | AI is disabled and the operation needs a provider |
| 503 | `AI_PROVIDER_NOT_CONFIGURED` | Role's key missing. Message names the variable, never a value |
| 502 | `AI_PROVIDER_AUTH_FAILED` | Provider rejected the key |
| 429 | `AI_RATE_LIMITED` | Provider 429; `Retry-After` header when known |
| 504 | `AI_PROVIDER_TIMEOUT` | Provider did not answer in time |
| 502 | `AI_PROVIDER_UNAVAILABLE` | Provider 5xx or network failure |
| 502 | `AI_INVALID_RESPONSE` | Malformed or schema-violating model output (rejected, never executed) |
| 502 | `AI_PROVIDER_REJECTED_INPUT` | Provider refused an input (appears as a source failure) |
| 409 | `SOURCE_NOT_READY` | A selected source is not `ready`; `details` lists each one |
| 409 | `CONFLICT` | Concurrent message write; retry |
| 413 | `PAYLOAD_TOO_LARGE` | Upload over the limit |
| 422 | `VALIDATION_ERROR` | Bad body/query, unsupported file type, unknown source id |
| 400 | `INVALID_OPERATION` | Illegal state transition |

Messages are fixed, client-safe text. Provider response bodies are never forwarded.

##### AI disabled / unconfigured behavior

| Operation | AI disabled | Key missing |
| --------- | ----------- | ----------- |
| `POST /conversations/{id}/messages`, `POST /recommendations/generate` | 503 `AI_DISABLED`, nothing persisted | 503 `AI_PROVIDER_NOT_CONFIGURED` (names `GROQ_API_KEY`) |
| Upload PDF/PNG/JPEG | File accepted and stored; source becomes `failed` with `error_code` `AI_DISABLED`; retryable | `failed` with `AI_PROVIDER_NOT_CONFIGURED` (names `GEMINI_API_KEY`) |
| Upload TXT | Processed locally, `ready` | same |
| Every read/list/get, create conversation, delete source, recommendation decisions | Work normally | Work normally |
| Goals, Activity Monitor, extension ingestion | Unchanged | Unchanged |

##### Sources (documents)

| Method | Path | Purpose |
| ------ | ---- | ------- |
| POST | `/api/v1/sources` | Upload (`multipart/form-data`: `file`, optional `title` ≤120). **201** new; **200** if identical content (SHA-256) already exists: the existing record is returned and nothing is reprocessed |
| GET | `/api/v1/sources` | List (`status`, `limit` ≤100, `offset`), newest first |
| GET | `/api/v1/sources/{id}` | Details and status |
| POST | `/api/v1/sources/{id}/retry` | **202.** Explicit retry; only from `failed`, else 400 |
| DELETE | `/api/v1/sources/{id}` | **204.** Removes file, chunks and FTS rows |

Accepted types (decided from content bytes, never extension or client MIME):
PDF, PNG, JPEG, and UTF-8 TXT. Anything else, an empty file, or a title over 120
characters is 422; over the size limit is 413. DOCX is not supported. Files are
stored as `<sources dir>/<uuid>.bin` with mode 0600; the user's filename is kept
only as sanitized display text and never builds a path.

Processing states (`status`):

| State | Meaning |
| ----- | ------- |
| `pending` | Stored, waiting for the background task (or re-queued by retry) |
| `processing` | A worker claimed it (atomic `pending → processing`; attempts + 1) |
| `ready` | Text extracted, chunked and indexed; usable in conversations |
| `failed` | Terminal until retried. `error_code` / `error_message` explain why |

Processing runs as a FastAPI background task (no queue). TXT is processed
locally with no provider. PDF and images go to the Document provider as inline
data only (no provider-side file storage). Failure never deletes the stored
file. `error_code` values: `AI_DISABLED`, `AI_PROVIDER_NOT_CONFIGURED`,
`AI_PROVIDER_AUTH_FAILED`, `AI_RATE_LIMITED`, `AI_PROVIDER_TIMEOUT`,
`AI_PROVIDER_UNAVAILABLE`, `AI_INVALID_RESPONSE`, `AI_PROVIDER_REJECTED_INPUT`
(the provider refused an otherwise valid upload), `NO_TEXT_EXTRACTED`,
`STORAGE_ERROR`, `INTERNAL_ERROR`, `PROCESSING_INTERRUPTED`.

Interrupted processing: a source in `processing` with no update for
`KLISHTALASA_PROCESSING_STALE_SECONDS` (server restart or crash) is marked
`failed` / `PROCESSING_INTERRUPTED` the next time sources are listed, read or
retried, and can then be retried explicitly. A recent `processing` source cannot
be retried (400). Deleting a source while it is processing is safe; the result
is discarded.

`SourceRead`: `id`, `title`, `original_filename`, `media_type`, `size_bytes`,
`content_sha256`, `status`, `error_code?`, `error_message?`, `processing_attempts`,
`page_count?`, `chunk_count`, `summary?`, `created_at`, `updated_at`, `processed_at?`.

Retrieval: text is split on line boundaries into chunks of about 1,200
characters (no overlap) and indexed in SQLite FTS5 (`unicode61`; no embeddings,
no third key). `locator` is `page N` only when the provider reported a plausible
page, `lines A-B` (computed locally) for TXT, otherwise `null`. Nothing is
inferred. Limitation: the tokenizer splits on whitespace and punctuation, so
languages written without spaces (Japanese, Chinese) match poorly.

##### Conversations

| Method | Path | Purpose |
| ------ | ---- | ------- |
| POST | `/api/v1/conversations` | Create (`{"title"?: str ≤120}`) → 201 |
| GET | `/api/v1/conversations` | List, most recently active first |
| GET | `/api/v1/conversations/{id}` | Details (`title` is `null` until the first message sets it) |
| GET | `/api/v1/conversations/{id}/messages` | History, `seq` ascending (`limit` ≤200, `offset`) |
| POST | `/api/v1/conversations/{id}/messages` | Send a message, receive the AI reply |

There is one implicit owner (single-user app); no user id exists. Order is the
per-conversation `seq`, unique per conversation.

Send body (`extra` fields are rejected):

``` json
{
  "content": "How should I split this week between algebra and Japanese?",
  "source_ids": ["<source uuid>"],
  "include_goals": true,
  "activity_days": null,
  "activity_domain_limit": 5
}
```

* `content`: 1–8000 characters after trimming.
* `source_ids` (max 10, default `[]`): **the only way documents are used.** Nothing
  is retrieved from sources that are not listed; uploaded documents are never
  included automatically.
* `include_goals` (default `true`): active goals only, at most 20 (title,
  description truncated to 300 characters, category, priority, status, target
  date). The Goal model has no progress field, so none is sent.
* `activity_days` (1–30, default `null`): `null` means **activity is not sent**.
  When set, only the existing aggregate is sent: minutes per category and the
  top `activity_domain_limit` (0–10) bare domains. No raw events, URLs, titles
  or page content. The prompt states that foreground time is not proof of
  attention, productivity or learning.

Source selection rules:

| Situation | Behavior |
| --------- | -------- |
| `source_ids` empty/omitted | No retrieval. `grounding: "general"` |
| Unknown or deleted id | 422 `VALIDATION_ERROR`, detail names the id; nothing persisted |
| Source `pending`/`processing`/`failed` | 409 `SOURCE_NOT_READY`, detail names id and status; nothing persisted |
| Ready source, no matching excerpt | Request succeeds; the model is told no relevant excerpt exists; `grounding: "general"`, `source_chunks: 0` |
| Source deleted after it was cited | Old messages keep their citation snapshot (title, locator) |

Response **201**:

``` json
{
  "data": {
    "user_message": {"id": "uuid", "seq": 1, "role": "user", "content": "...", "created_at": "..."},
    "assistant_message": {
      "id": "uuid", "seq": 2, "role": "assistant", "content": "...",
      "grounding": "documents",
      "citations": [{"label": "S1", "source_id": "uuid", "source_title": "Algebra notes",
                     "chunk_id": "uuid", "locator": "page 3"}],
      "context_used": {"goals": 3, "activity_days": null, "source_chunks": 4},
      "model": "openai/gpt-oss-120b",
      "usage": {"prompt_tokens": 812, "completion_tokens": 190, "total_tokens": 1002, "reported_by": "provider"},
      "created_at": "..."
    }
  }
}
```

Grounded vs general: excerpts are passed as labelled `S1…Sn` blocks marked as
untrusted data. A citation is returned only if the model cited a label that was
actually supplied; any other label is dropped. `grounding` is `documents` when at
least one valid citation exists and `general` otherwise (the system prompt
requires the model to say when an answer is not grounded in the user's
documents). `usage` is present only when the provider reported it
(`reported_by: "provider"`); otherwise `null`. No token estimates are made.

Atomicity: both messages are written in **one transaction, only after the
provider succeeded**. Any provider error leaves the history untouched and the
same message can simply be sent again. Context window: the last 12 messages,
capped at 24,000 characters, plus the current message; no rolling summary.

##### Recommendations

Statuses: `pending`, `accepted`, `edited`, `rejected`, `expired`, and the
approved `completed`. There is no `dismissed`. Kinds: `goal`, `schedule`,
`policy`, `study`, `general`; the AI may generate only `goal`, `schedule`,
`study` and `general`.

| Method | Path | Purpose |
| ------ | ---- | ------- |
| POST | `/api/v1/recommendations/generate` | Ask the Chat role for up to 5 recommendations → **201**, all `pending` |
| GET | `/api/v1/recommendations` | List (`status`, `kind`, `limit` ≤100, `offset`), newest first |
| GET | `/api/v1/recommendations/{id}` | Details |
| POST | `/api/v1/recommendations/{id}/decision` | `accepted` / `edited` / `rejected` |
| POST | `/api/v1/recommendations/{id}/complete` | `accepted` or `edited` → `completed` |

Generate body: `{"conversation_id"?: uuid, "focus"?: str ≤500, "activity_days": 1–30 (default 7), "activity_domain_limit": 0–10 (default 5), "include_goals": true, "source_ids": []}`.
Unlike chat, generation sends the 7-day aggregate by default because activity is
its purpose; it is the caller's explicit action to generate. Retrieval uses the
focus text plus active goal titles, and only from the listed `source_ids`. If a
`conversation_id` is given, its last six messages are included.

Model output must match a strict schema (`kind`, `title` ≤120, `rationale` ≤1000,
optional `payload` object ≤4000 JSON characters, no extra fields, ≤5 items). Any
violation rejects the **whole** batch with 502 `AI_INVALID_RESPONSE` and saves
nothing. A `payload` is stored and displayed only; it is never executed.

`RecommendationRead`: `id`, `kind`, `title`, `rationale`, `payload?`, `status`,
`evidence` (`goal_ids`, `activity_days`, `source_chunks[{label, source_id,
chunk_id, locator}]`), `conversation_id?`, `model?`, `created_at`, `decided_at?`,
`completed_at?`.

Decision body: `{"decision": "accepted|edited|rejected", "title"?, "rationale"?, "edited_payload"?}`.
`edited` needs at least one edit; edits with any other decision are 422.

Transitions (anything else is 400 `INVALID_OPERATION`):

| From | To |
| ---- | -- |
| `pending` | `accepted`, `edited`, `rejected` (via `/decision`) |
| `accepted`, `edited` | `completed` (via `/complete`) |
| `rejected`, `completed`, `expired` | none |

`expired` exists but nothing sets it automatically in the MVP. **Accepting or
completing a recommendation performs no backend action.** Goals, policies,
restrictions and activity classifications are never changed by the AI or by a
status change.

##### Database changes and migration chain

New tables only; nothing existing is altered. Chain: `0002 → ai01 → ai02 → ai03`.

| Revision | Creates |
| -------- | ------- |
| `ai01` | `source_documents`, `document_chunks` (FK `ON DELETE CASCADE`), FTS5 table `document_chunks_fts` |
| `ai02` | `conversations`, `conversation_messages` (FK `ON DELETE CASCADE`, `UNIQUE(conversation_id, seq)`) |
| `ai03` | `recommendations` (`conversation_id` FK `ON DELETE SET NULL`) |

See `docs/DATABASE.md`. Final ordering relative to other pending migrations is
resolved at integration by changing `ai01`'s `down_revision`.

##### Privacy and safety summary

Sent to providers only: the user's message, selected excerpts, bounded goal
fields and (on request) the aggregate activity summary, and for sources the file
itself to the Document provider. Never sent: raw activity events, URLs, page
content, credentials, other conversations. Uploaded documents are untrusted
data, fenced in the prompt and unable to override system rules. Logs contain no
keys, prompts, document text or message text.

##### Not implemented yet (deferred)

P1: `GET /ai/status`, explicit connection-test endpoints, usage tracking and
dashboard. P2: UI-managed or encrypted credentials, embeddings, autonomous
workspace actions, job orchestration. Also deferred: DOCX, automatic
recommendation expiry, rolling conversation summaries, `/supervisor/evaluations`
(M6). A future API Settings page can be built on a settings/status service that
reports `configured` booleans only and never returns key material.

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
