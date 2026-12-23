# M5 Policy & Restriction Engine — backend contract (v1)

Status: final M5 backend contract, including overrides (section 4). Base path
`/api/v1`. Browser enforcement (extension) and web UI are not part of this work.

## 1. Model

A policy is a user-owned rule that blocks a list of domains. It has one of three
statuses:

| Status | Meaning | Sent to extension |
|---|---|---|
| `draft` | Not approved (new, or rule edited since approval) | no |
| `active` | Approved by the user | yes |
| `paused` | Approved, temporarily switched off by the user | no |

| From | Action | To |
|---|---|---|
| (none) | create | `draft` |
| `draft` | approve | `active` |
| `active` | pause | `paused` |
| `paused` | resume | `active` |
| `active`, `paused` | PATCH that changes the rule | `draft` (`approved_at` cleared) |
| any | PATCH of only `name`/`description` | unchanged |

Any other transition is `400 INVALID_OPERATION`. There is no delete or archive.
A policy with `created_by` = `ai` follows the same rules: it is never enforced
before approval, in any supervision mode (including "Malas"). Nothing activates a
policy automatically. No API or AI path currently creates one.

## 2. Policy object

| Field | Type | Notes |
|---|---|---|
| `id` | UUID | |
| `name` | string | 1–120, trimmed |
| `description` | string or null | ≤ 2000; blank is stored as null |
| `status` | `draft` \| `active` \| `paused` | read-only |
| `rule_type` | `block_domains` | the only value in v1 |
| `rule_config` | `{"domains": [string]}` | 1–100 entries |
| `rule_config_version` | integer | `1`; read-only |
| `created_by` | `user` \| `ai` | read-only |
| `revision` | integer ≥ 1 | read-only; +1 on every change, including status and overrides |
| `active_overrides` | [Override] | read-only; live overrides only, soonest expiry first |
| `approved_at` | datetime or null | read-only |
| `created_at`, `updated_at` | datetime | read-only |

Datetimes are UTC ISO-8601 with offset. M5 accepts no datetime input and has no
schedules (deferred from M5), so no timezone is involved.

### Domains
Each entry is a bare hostname, normalized like activity domains: trimmed,
lowercased, trailing dot removed, IDN converted to punycode. Schemes, ports,
paths, wildcards, IP addresses and single labels (`localhost`) are rejected.
Duplicates after normalization are removed, order kept. `www.` is not stripped.

## 3. Endpoints (web)

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/policies?status=&limit=50&offset=0` | — | 200 `{data:[Policy], meta:{limit,offset,total}}` |
| POST | `/policies` | `name`*, `rule_type`*, `rule_config`*, `description` | 201 `{data: Policy}` |
| GET | `/policies/{id}` | — | 200 `{data: Policy}` |
| PATCH | `/policies/{id}` | `revision`*, plus any of `name`, `description`, `rule_type`, `rule_config` | 200 `{data: Policy}` |
| POST | `/policies/{id}/approve` | `revision`* | 200 `{data: Policy}` |
| POST | `/policies/{id}/pause` | `revision`* | 200 `{data: Policy}` |
| POST | `/policies/{id}/resume` | `revision`* | 200 `{data: Policy}` |

`*` required. `limit` is 1–100. Newest first. Unknown body fields are rejected.
`name`, `rule_type`, `rule_config` may be omitted from PATCH but not null. A
PATCH that changes nothing returns the policy as is (no revision bump, no audit
event, status kept).

Every POST and PATCH must send `Content-Type: application/json`. This forces a
CORS preflight, so another website cannot approve or pause a policy with a
"simple" cross-origin request.

`revision` is the value the user last saw. If it is stale the call returns
`409 CONFLICT` and nothing changes; refetch, show the current rule, and ask again.

## 4. Overrides

An override is a temporary exception for **one domain within one policy**. It
never changes the policy's status or rule, and never affects other policies.

### Override object
| Field | Type | Notes |
|---|---|---|
| `id` | UUID | |
| `domain` | string | normalized as in section 2 |
| `reason` | string | 1–500, trimmed |
| `duration_minutes` | `5` \| `15` \| `30` | integer |
| `created_at` | datetime | |
| `expires_at` | datetime | `created_at` + duration |

### Endpoints
| Method | Path | Body (all required) | Success |
|---|---|---|---|
| POST | `/policies/{id}/overrides` | `revision`, `domain`, `reason`, `duration_minutes` | 201 `{data: Policy}` |
| POST | `/policies/{id}/overrides/{override_id}/end` | `revision` | 200 `{data: Policy}` |

Both follow the write rules in section 3 (JSON content type, current `revision`)
and return the updated policy with its new `revision` and `active_overrides`.
There is no separate override list or history endpoint.

### Lifecycle
- **Create:** the policy must be `active` (else `400`). `domain` must be covered
  by that policy: equal to, or a subdomain of, one of its domains (else `422` on
  `domain`). A parent of a blocked domain is not covered.
- **One live override per policy and exact domain** (else `409`). There is no
  extend or renew; end it first or wait. Nothing limits how often a new one can
  be created after that.
- **Expiry:** an override is live while `now < expires_at` and it has not been
  ended. At `expires_at` exactly it is expired. Expiry is evaluated on read: no
  background job, no `revision` change and no audit event.
- **Early end:** by the user, via `/end`. Ending an expired or already ended
  override is `400`; an override of another policy is `404`.
- **Policy leaves `active`** (pause, or a rule edit): its live overrides end in
  the same transaction, each audited. Resume or re-approval does not revive
  them. A name or description edit leaves them running.

### Effect and multiple policies
An override for domain `d` excepts `d` and its subdomains from its own policy.
A host is blocked when **at least one** active policy covers it and that policy
has no live override covering the host.

Example: policies A and B both block `youtube.com`. An override on A leaves the
site blocked by B. To allow it, the user must create one override on each.
The UI should warn when another active policy also covers the domain.

## 5. Extension distribution

`GET /extension/policies` uses the same authentication as activity ingestion
(bearer token, loopback Host, Origin allowlist). Response has
`Cache-Control: no-store`.

```json
{"data": {
  "generated_at": "2026-12-23T03:00:00Z",
  "snapshot": "<64 hex chars>",
  "policies": [{"id": "…", "name": "Focus", "revision": 3,
                "rule_type": "block_domains", "rule_config_version": 1,
                "rule_config": {"domains": ["youtube.com"]},
                "exceptions": [{"id": "…", "domain": "m.youtube.com",
                                "expires_at": "2026-12-23T03:15:00Z"}]}],
  "blocked_domains": ["youtube.com"]
}}
```

Only `active` policies are included, each with its live overrides as
`exceptions` (the reason is not sent). `snapshot` changes when active policies,
their revisions or their live exceptions change, including by expiry.

`blocked_domains` keeps its v1 meaning: the sorted union of the rules, **before**
exceptions. **Change:** it is no longer enough to decide blocking. A client must
evaluate `policies` with their `exceptions`. A client that ignores exceptions
over-blocks; it never under-blocks.

### Evaluation
A host matches a domain when it equals it or is a subdomain of it.
`youtube.com` matches `youtube.com` and `m.youtube.com`, not `notyoutube.com` or
`youtube.com.evil.example`. Combine per section 4. Outcomes are only "blocked"
or "not blocked".

### Client obligations (extension follow-up, not implemented)
- Each successful response replaces the cached set entirely.
- On failure, **keep enforcing the last successfully synchronized rules**, and
  disclose that they are stale, with the last successful sync time.
- Honor each exception's `expires_at` locally, including while stale.
- While stale, the client cannot learn of new overrides, early ends, pauses or
  edits. Disclose this.
- Recheck open tabs when an exception expires.
- Disclose limits: browser only; bypassable by disabling or removing the
  extension, or by using another browser, profile or app.

## 6. Errors
Standard envelope `{"error":{"code","message","details?":[{"field","issue"}]}}`.

| HTTP | Code | When |
|---|---|---|
| 422 | `VALIDATION_ERROR` | bad body, query, id, content type, or override domain not covered |
| 404 | `NOT_FOUND` | unknown policy, or override not of that policy |
| 400 | `INVALID_OPERATION` | action not allowed in the current policy or override state |
| 409 | `CONFLICT` | stale `revision`, or a live override already exists for the domain |
| 401 / 403 / 503 | `UNAUTHENTICATED` / `FORBIDDEN` / `SERVICE_UNAVAILABLE` | extension endpoint only |

## 7. Audit
Each successful change writes one `audit_events` row in the same transaction:
actions `policy.created`, `policy.updated`, `policy.approved`, `policy.paused`,
`policy.resumed`, `policy.override_created`, `policy.override_ended`, with
`from_status`, `to_status`, `revision`. Override events add `override_id`;
`override_ended` adds `cause`: `user`, `policy_paused` or `rule_changed`. Domains,
names and reasons are not copied; override rows are kept permanently and hold
them. Natural expiry writes no event (`expires_at` records it). There is no audit
read endpoint and no evaluation endpoint.

## 8. Database and migration
Chain: `pt01 → pl01 → pl02` (head). Only new tables; nothing existing changes.
`pl01` creates:

- `policies`: `id`, `name`, `description?`, `status`, `rule_type`,
  `rule_config` (JSON), `rule_config_version`, `created_by`, `revision`,
  `approved_at?`, `created_at`, `updated_at`. CHECKs on enums, name length,
  `revision >= 1`, and `approved_at` null exactly when `status = draft`.
  Index `(status)`.
- `audit_events`: `id`, `actor_type`, `action`, `resource_type`, `resource_id`,
  `occurred_at`, `metadata` (JSON). Index `(resource_type, resource_id)`.

`pl02` creates `policy_overrides`: `id`, `policy_id` (FK, `ON DELETE RESTRICT`),
`domain`, `reason`, `duration_minutes`, `created_at`, `expires_at`, `ended_at?`.
CHECKs on duration, lengths and time order. Index `(policy_id, expires_at)`.

Downgrading `pl02` **destroys override records** (their audit events remain).
Downgrading `pl01` **destroys policies and audit history**. Back up first.

## 9. Workflows

Create and approve:
```
POST /api/v1/policies
{"name":"Focus","rule_type":"block_domains","rule_config":{"domains":["YouTube.com","x.com"]}}
→ 201 {"data":{"id":"P","status":"draft","revision":1,
       "rule_config":{"domains":["youtube.com","x.com"]},"approved_at":null,…}}

POST /api/v1/policies/P/approve   {"revision":1}  → status "active", revision 2
```
Pause and resume: `POST …/pause {"revision":2}` → `paused`, 3;
`POST …/resume {"revision":3}` → `active`, 4.

Override for 15 minutes, then end early (policy at revision 4):
```
POST /api/v1/policies/P/overrides
{"revision":4,"domain":"youtube.com","reason":"Lecture video","duration_minutes":15}
→ 201, status "active", revision 5, active_overrides:[{"id":"O",…}]

POST /api/v1/policies/P/overrides/O/end   {"revision":5}
→ 200, revision 6, active_overrides: []
```

Edit an active rule: `PATCH /api/v1/policies/P
{"revision":6,"rule_config":{"domains":["x.com"]}}` → `draft`, 7. Blocking
**stops** until approved again. The UI should say so before saving.

## 10. UI notes
Label `draft` as "not enforced". `active` means approved and offered to the
extension, not proof that a browser is enforcing it; the backend does not know
whether the extension has synced. Refetch the policy when an override's
`expires_at` passes.

## 11. Deferred
- Schedules (`schedule_config`).
- Extension enforcement and stale-cache handling (section 5).
- Policy deletion, audit browsing, evaluation endpoint.
