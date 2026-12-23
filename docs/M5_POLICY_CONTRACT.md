# M5 Policy & Restriction Engine — backend contract (v1)

Status: implemented on the backend, except the items in section 10. Base path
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
before approval. No API or AI path currently creates one.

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
| `revision` | integer ≥ 1 | read-only; +1 on every change, including status |
| `approved_at` | datetime or null | read-only |
| `created_at`, `updated_at` | datetime | read-only |

Datetimes are UTC ISO-8601 with offset. M5 accepts no datetime input and has no
schedules, so no timezone is involved.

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

## 4. Extension distribution

`GET /extension/policies` uses the same authentication as activity ingestion
(bearer token, loopback Host, Origin allowlist). Response has
`Cache-Control: no-store`.

```json
{"data": {
  "generated_at": "2026-12-23T03:00:00Z",
  "snapshot": "<64 hex chars>",
  "policies": [{"id": "…", "name": "Focus", "revision": 2,
                "rule_type": "block_domains", "rule_config_version": 1,
                "rule_config": {"domains": ["youtube.com"]}}],
  "blocked_domains": ["youtube.com"]
}}
```

Only `active` policies are included. `blocked_domains` is their sorted union.
`snapshot` changes when the set of active policies or their revisions change.

### Evaluation
A host is blocked when it equals a blocked domain or is a subdomain of it.
`youtube.com` blocks `youtube.com` and `m.youtube.com`, not `notyoutube.com` or
`youtube.com.evil.example`. Blocking `m.youtube.com` does not block
`youtube.com`. Outcomes are only "blocked" or "not blocked": there are no allow
rules, so active policies cannot conflict.

### Client obligations (not yet implemented in the extension)
- Each successful response replaces the cached set entirely.
- On failure, disclose that policies are stale and show the last successful
  sync time. Whether to keep or drop cached rules when stale is undecided.
- Disclose limits: browser only; bypassable by disabling or removing the
  extension, or by using another browser, profile or app.

## 5. Errors
Standard envelope `{"error":{"code","message","details?":[{"field","issue"}]}}`.

| HTTP | Code | When |
|---|---|---|
| 422 | `VALIDATION_ERROR` | bad body, query, id or content type |
| 404 | `NOT_FOUND` | unknown policy |
| 400 | `INVALID_OPERATION` | transition not allowed from current status |
| 409 | `CONFLICT` | stale `revision` |
| 401 / 403 / 503 | `UNAUTHENTICATED` / `FORBIDDEN` / `SERVICE_UNAVAILABLE` | extension endpoint only |

## 6. Audit
Each successful change writes one `audit_events` row in the same transaction:
actions `policy.created`, `policy.updated`, `policy.approved`, `policy.paused`,
`policy.resumed`, with `from_status`, `to_status`, `revision`. Domains and names
are not copied. There is no audit read endpoint (none is in `API.md`).

## 7. Database and migration
Revision `pl01`, `down_revision` `pt01`. Two new tables; nothing existing changes.

- `policies`: `id`, `name`, `description?`, `status`, `rule_type`,
  `rule_config` (JSON), `rule_config_version`, `created_by`, `revision`,
  `approved_at?`, `created_at`, `updated_at`. CHECKs on enums, name length,
  `revision >= 1`, and `approved_at` null exactly when `status = draft`.
  Index `(status)`.
- `audit_events`: `id`, `actor_type`, `action`, `resource_type`, `resource_id`,
  `occurred_at`, `metadata` (JSON). Index `(resource_type, resource_id)`.

Downgrade drops both tables, **destroying policies and audit history**. Back up
the database first.

## 8. Workflows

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

Edit an active rule: `PATCH /api/v1/policies/P
{"revision":4,"rule_config":{"domains":["x.com"]}}` → `draft`, 5. Blocking
**stops** until approved again. The UI should say so before saving.

## 9. UI notes
Label `draft` as "not enforced". `active` means approved and offered to the
extension, not proof that a browser is enforcing it; the backend does not know
whether the extension has synced.

## 10. Open product decisions (not implemented)
1. **Override.** The roadmap requires it but does not define it. Is it a
   temporary bypass of one domain or a whole policy? How long, chosen from what
   limits? Is a reason or a delay required? Is it different from pause?
2. **Schedules** (`schedule_config`, optional in `DATABASE.md`). Are time windows
   needed in M5? If so, days/times and which timezone?
3. **Supervision modes.** `README.md` says "Malas" lets the AI block sites under
   configured rules; `ROADMAP.md` forbids enforcing AI suggestions before
   approval. v1 requires approval always.
4. **Stale cache** in the extension: keep blocking or stop (see section 4).
