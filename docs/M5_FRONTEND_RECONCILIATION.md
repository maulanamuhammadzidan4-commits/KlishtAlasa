# M5 Policy & Restriction Engine — Frontend Reconciliation Report

**Source of truth:** `docs/M5_POLICY_CONTRACT.md` on `feat/policy-engine-backend` (commit `1207717`, contract v1)  
**Frontend baseline:** `feat/policy-engine-web` commits `db0dcf4` and `0fdcab4`  
**Status:** Preparation complete — real HTTP API integration intentionally paused until the backend engineer finalizes the override contract.

---

## 1. Fields, Enums, Envelopes, and Error Codes

### 1.1 Policy Object Fields

| Provisional FE field (`db0dcf4`) | Backend v1 field (`M5_POLICY_CONTRACT.md`) | Status | Required change |
|---|---|---|---|
| `id: string` | `id: UUID` | **Match** | None |
| `name: string` (1–120, trimmed) | `name: string` (1–120, trimmed) | **Match** | None |
| `description: string \| null` (≤ 1000) | `description: string \| null` (≤ 2000; blank → `null`) | **Mismatch** | Raise max length from `1000` to `2000` |
| `status: "draft" \| "approved" \| "paused" \| "archived"` | `status: "draft" \| "active" \| "paused"` | **Mismatch** | Rename `approved` → `active`; remove `archived` |
| `category: "social_media" \| "anime" \| "art" \| "other"` | *(not in backend schema)* | **Mismatch** | Remove `category` from policy payload and filters |
| *(missing)* | `rule_type: "block_domains"` | **Missing** | Add `rule_type` (only value in v1) |
| `domains: string[]` (1–50) | `rule_config: { domains: string[] }` (1–100) | **Mismatch** | Nest under `rule_config.domains`; raise max from `50` to `100` |
| *(missing)* | `rule_config_version: integer` (`1`, read-only) | **Missing** | Add read-only `rule_config_version` |
| `origin: "user" \| "ai_suggested"` | `created_by: "user" \| "ai"` | **Mismatch** | Rename `origin` → `created_by`; rename `ai_suggested` → `ai` |
| *(missing)* | `revision: integer >= 1` (read-only) | **Missing** | Add `revision` to read model and require on PATCH + transitions |
| `approved_at: string \| null` | `approved_at: datetime \| null` | **Match** | None (null iff `status === "draft"`) |
| `paused_at: string \| null` | *(not in backend schema)* | **Mismatch** | Remove `paused_at` |
| `archived_at: string \| null` | *(not in backend schema)* | **Mismatch** | Remove `archived_at` |
| `created_at`, `updated_at` | `created_at`, `updated_at` (UTC ISO-8601) | **Match** | None |
| `active_override: PolicyOverride \| null` | *(pending backend finalization, §10.1)* | **Deferred** | Keep isolated/provisional; do not assume final schema |

### 1.2 Request Bodies & Query Params

| Operation | Provisional FE (`db0dcf4`) | Backend v1 (`M5_POLICY_CONTRACT.md`) | Status |
|---|---|---|---|
| List policies | `status?`, `category?`, `search?`, `limit=20`, `offset=0` | `GET /api/v1/policies?status=&limit=50&offset=0` (`limit` 1–100, newest first) | **Mismatch** — drop `category` & `search`; default `limit` to `50` |
| Get policy | `getPolicy(id)` | `GET /api/v1/policies/{id}` | **Match** |
| Create draft | `{ name, category, domains, description? }` | `POST /api/v1/policies` `{ name*, rule_type*, rule_config*, description? }` | **Mismatch** — replace `category`/`domains` with `rule_type`/`rule_config` |
| Update policy | `{ name?, category?, domains?, description? }` | `PATCH /api/v1/policies/{id}` `{ revision*, name?, description?, rule_type?, rule_config? }` | **Mismatch** — must send `revision`; never send explicit `null` for `name`/`rule_type`/`rule_config`; unknown fields rejected |
| Approve | `approvePolicy(id)` | `POST /api/v1/policies/{id}/approve` `{ revision* }` | **Mismatch** — must send `revision` JSON body |
| Pause | `pausePolicy(id)` | `POST /api/v1/policies/{id}/pause` `{ revision* }` | **Mismatch** — must send `revision` JSON body |
| Resume | `resumePolicy(id)` | `POST /api/v1/policies/{id}/resume` `{ revision* }` | **Mismatch** — must send `revision` JSON body |
| Headers | `apiRequest` sends `Content-Type: application/json` only when body is present | Every POST/PATCH **must** send `Content-Type: application/json` | **Compatible** once `{ revision }` body is sent on all transitions |

### 1.3 Response Envelopes

- Single item: `{ "data": Policy }` — **Match** with `ApiSuccessResponse<T>`.
- List: `{ "data": Policy[], "meta": { "limit": number, "offset": number, "total": number } }` — **Match** with `ApiListResponse<T>`.
- Error envelope: `{ "error": { "code", "message", "details"?: [{ "field", "issue" }] } }` — **Match** with `ApiErrorResponse`.

### 1.4 Error Codes

| HTTP | Backend code | Meaning | Frontend handling |
|---|---|---|---|
| `422` | `VALIDATION_ERROR` | Bad body, query, id, or missing `Content-Type: application/json` | Displayed via `ErrorAlert` with `details` list |
| `404` | `NOT_FOUND` | Unknown policy ID | Displayed via `ErrorAlert` |
| `400` | `INVALID_OPERATION` | Transition not allowed from current status | Displayed via `ErrorAlert` with refresh hint |
| `409` | `CONFLICT` | Stale `revision` | Dedicated conflict recovery banner + **Reload Latest Policy** action |
| `401`/`403`/`503` | `UNAUTHENTICATED`/`FORBIDDEN`/`SERVICE_UNAVAILABLE` | Extension endpoint only (`GET /extension/policies`) | Not called by web UI |

Note: The provisional frontend used `501 POLICY_CONTRACT_PENDING` strictly as a local sentinel while disconnected from the backend. It is not a backend error code.

---

## 2. Revision Handling & Conflict Recovery

- Every policy carries an integer `revision >= 1` that increments by `+1` on every state or data mutation (a no-op PATCH leaves `revision`, `status`, and audit log unchanged).
- `PATCH /policies/{id}`, `POST /policies/{id}/approve`, `POST /policies/{id}/pause`, and `POST /policies/{id}/resume` **require** the `revision` the user last saw.
- On `409 CONFLICT`:
  - Backend changes nothing.
  - UI displays a dedicated conflict alert explaining that the policy was modified elsewhere.
  - UI provides a **Reload Latest Policy** button that invalidates and refetches the policy detail (and list), displays the current revision/status/domains, and asks the user to confirm before retrying.
  - The edit form does not silently overwrite the newer revision.

---

## 3. Policy Lifecycle Differences

| Transition | Provisional FE (`db0dcf4`) | Backend v1 (`M5_POLICY_CONTRACT.md`) |
|---|---|---|
| Create | `draft` | `draft` (`approved_at: null`, `revision: 1`, `created_by: "user"`) |
| Approve | `draft` → `approved` | `draft` → `active` (`approved_at` set) |
| Pause | `approved` → `paused` | `active` → `paused` |
| Resume | `paused` → `approved` | `paused` → `active` |
| Edit rule on `active`/`paused` | Kept status unchanged (wrong) | Returns to `draft` and clears `approved_at` |
| Edit metadata only (`name`/`description`) on `active`/`paused` | Kept status unchanged | Keeps status and `approved_at` unchanged |
| Archive / Delete | Present with confirmation dialog | **Not in contract** — removed from UI |
| AI-created policy (`created_by: "ai"`) | Never enforced before approval | Never enforced before approval (no creation path exists yet) |

---

## 4. Domain Normalization Differences

| Rule | Provisional FE (`db0dcf4`) | Backend v1 (`normalize_domain`) | Reconciliation |
|---|---|---|---|
| Trim & lowercase | Yes | Yes | **Match** |
| Trailing dot removal | Removed **all** trailing dots (`while endsWith(".")`) | Removes **one** trailing dot (`removesuffix(".")`) | **Aligned** to strip one trailing dot |
| `www.` preservation | Preserved | Preserved | **Match** |
| Duplicates | Rejected as validation error | Silently deduplicated, order preserved | **Aligned** to deduplicate preserving order (with UI preview note) |
| Single-label host (`localhost`) | Rejected | Rejected | **Match** |
| Schemes / ports / paths / queries / wildcards | Rejected | Rejected | **Match** |
| IP addresses | Not explicitly checked (`1.2.3.4` passed regex!) | Rejected (`labels[-1].isdigit()`) | **Aligned** to reject numeric final label (covers IPv4 literals) |
| Max domains per policy | `50` | `100` | **Aligned** to `100` |
| Max raw domain input | `253` | `300` raw, `253` after IDN encoding | Documented; final check runs server-side |
| IDN / punycode | Regex rejects non-ASCII | `encode("idna").decode("ascii")` | **Known limitation:** frontend does not bundle an IDNA encoder; backend remains authoritative for punycode conversion |

---

## 5. UI Features Without Backend Endpoints

| Feature from `db0dcf4` | Backend endpoint? | Product decision & action taken |
|---|---|---|
| Archive policy | No | **Not in contract** — removed from UI & data source |
| Delete policy | No | **Not in contract** — removed from UI & data source |
| Audit events browser tab | No (written internally to `audit_events` only) | **Not required for core M5** — removed tab & panel |
| Policy evaluation preview tab | No (extension uses `GET /extension/policies` + local matcher) | **Not required for core M5** — removed tab & panel |
| Summary metrics endpoint | No | Replaced with client-derived counts from the loaded list clearly labelled as current-page/loaded counts |
| Category filter & search filter | No (`GET /policies` only supports `status`, `limit`, `offset`) | Removed unsupported `category` and server `search` params from contract query |
| Extension sync heartbeat | No web endpoint | UI explicitly discloses that the backend does **not** know whether the extension has synced (`active` = offered to extension, not proof of enforcement) |
| Schedules | Deferred (§10.2) | Not included |
| Override | Pending backend finalization (§10.1) | Provisional UI kept isolated and explicitly flagged pending final contract: single domain within one policy, required reason, `5` / `15` / `30` min duration, automatic expiry, no effect on other policies |

---

## 6. Required Warning When Editing Active or Paused Policies

Per `M5_POLICY_CONTRACT.md` §1 and §8, changing `rule_type` or `rule_config` on an `active` or `paused` policy returns it to `draft`, clears `approved_at`, and stops offering it to the browser extension until approved again.

The edit form (`PolicyForm.tsx`) detects whether the normalized `domains` list differs from the initial policy:
- **Rule changed on `active` or `paused` policy:** shows a high-visibility warning alert **before** saving explaining that saving will revert the policy to `draft`, clear approval, and stop blocking until re-approved.
- **Metadata only (`name` / `description`) changed on `active` or `paused` policy:** shows a neutral note confirming status and approval remain unchanged.

---

## 7. Next Step After Backend Finalizes Override

1. Read the finalized override endpoint paths, request/response schemas, and error codes from the updated `docs/M5_POLICY_CONTRACT.md`.
2. Replace `createContractPendingPolicyDataSource()` with an `apiRequest`-backed `PolicyDataSource` targeting `/api/v1/policies`, `/api/v1/policies/{id}`, `/api/v1/policies/{id}/approve`, `/api/v1/policies/{id}/pause`, `/api/v1/policies/{id}/resume`, and the finalized override endpoints.
3. Re-run `apps/web/scripts/validate.sh` and add live API integration verification.
