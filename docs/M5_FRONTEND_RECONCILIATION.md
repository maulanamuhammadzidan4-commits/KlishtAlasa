# M5 Policy & Restriction Engine — Frontend Reconciliation Report

**Source of truth:** `docs/M5_POLICY_CONTRACT.md` on `feat/policy-engine-backend` (final commit `51407e1a99ce27b09a033772e81375f2e2776946`, contract v1)
**Base commit:** `9fe603ea3cb359d40f5242d43a51d3fe4fa08b41`
**Frontend branch:** `feat/policy-engine-web`
**Status:** Reconciled and integrated with the real `apiRequest`-backed HTTP client.

---

## 1. Delta From Earlier Draft (`1207717` → `51407e1`)

The earlier reconciliation (`dc3427b` / `caf55f5`) targeted `1207717`, before overrides were specified and implemented. Final backend commit `51407e1` added:

| Area | Earlier (`1207717`) | Final (`51407e1`) | Frontend integration |
|---|---|---|---|
| Policy field | *(no override field)* | `active_overrides: Override[]` (read-only, live only, soonest expiry first) | Added to `PolicyRecord` in `src/types/policies.ts`; displayed in list badge, overview count, and detail panel |
| Override object | Provisional (`domain`, `reason`, `duration_minutes`, `expires_at`) | `{ id, domain, reason, duration_minutes, created_at, expires_at }` | Exact match in `PolicyOverride` |
| Create override | Provisional stub | `POST /api/v1/policies/{id}/overrides` body `{ revision, domain, reason, duration_minutes }` → `201 { data: Policy }` | Implemented in `api.ts` (`createPolicyOverride`) |
| End override | *(not implemented)* | `POST /api/v1/policies/{id}/overrides/{override_id}/end` body `{ revision }` → `200 { data: Policy }` | Implemented in `api.ts` (`endPolicyOverride`) |
| Override domain rule | Provisional exact-match only | Any normalized domain equal to, or a **subdomain** of, one of the policy's domains (parent rejected) | Updated `validateOverrideForm` with `isDomainCoveredBy` and free-text input with datalist + quick-pick buttons |
| Override revision bump | Provisional did not bump | Every override create/end increments `revision` by `+1` | Mutations update detail cache with returned `Policy` (new `revision`) and invalidate lists |
| Policy leaves `active` | No override side effect | Pausing or editing the rule on an `active` policy ends all live overrides in the same transaction; resume/re-approve does not revive them | Added pause confirmation dialog when `active_overrides.length > 0`, and override-termination warning on rule edits |
| Natural expiry | No refetch | Evaluated on read (`now < expires_at`); UI should refetch when `expires_at` passes | Added expiry timer in `PolicyDetailPanel` that invalidates detail and list queries once `expires_at` passes (guarded against duplicate triggers) |
| Multiple policies | No overlap check | An override applies only to its own policy; UI should warn when another active policy covers the domain | Added `useActivePoliciesForOverlapQuery` (`status=active&limit=100&offset=0`) + `OverlapWarningList` for blocking, overridden, subdomain, and incomplete-check warnings |
| Provisional boundary | `provisional-contract.ts`, `data-source-context.ts`, `PolicyDataSourceProvider.tsx` | All endpoints finalized | Removed provisional files; all calls go through `src/lib/api-client.ts` (`apiRequest`) |

---

## 2. Fields, Enums, Envelopes, and Error Codes

### 2.1 Policy Object (`PolicyRecord`)

All fields match `docs/M5_POLICY_CONTRACT.md` §2 exactly:
- `id` (UUID), `name` (1–120 trimmed), `description` (`string | null`, ≤ 2000; blank → `null`)
- `status`: `"draft" | "active" | "paused"` (read-only)
- `rule_type`: `"block_domains"`
- `rule_config`: `{ domains: string[] }` (1–100)
- `rule_config_version`: `number` (`1`, read-only)
- `created_by`: `"user" | "ai"` (read-only)
- `revision`: `number >= 1` (read-only; `+1` on every change including status and overrides)
- `active_overrides`: `PolicyOverride[]` (read-only; live overrides only, soonest expiry first)
- `approved_at`: `string | null` (read-only; null iff `status === "draft"`)
- `created_at`, `updated_at`: UTC ISO-8601 strings (read-only)

### 2.2 Supported Endpoints

| Method | Path | Body | Success |
|---|---|---|---|
| `GET` | `/api/v1/policies?limit=50&offset=0[&status=]` | — | `200 { data: Policy[], meta: { limit, offset, total } }` |
| `POST` | `/api/v1/policies` | `{ name, description?, rule_type, rule_config }` | `201 { data: Policy }` |
| `GET` | `/api/v1/policies/{id}` | — | `200 { data: Policy }` |
| `PATCH` | `/api/v1/policies/{id}` | `{ revision, name?, description?, rule_type?, rule_config? }` | `200 { data: Policy }` |
| `POST` | `/api/v1/policies/{id}/approve` | `{ revision }` | `200 { data: Policy }` |
| `POST` | `/api/v1/policies/{id}/pause` | `{ revision }` | `200 { data: Policy }` |
| `POST` | `/api/v1/policies/{id}/resume` | `{ revision }` | `200 { data: Policy }` |
| `POST` | `/api/v1/policies/{id}/overrides` | `{ revision, domain, reason, duration_minutes }` | `201 { data: Policy }` |
| `POST` | `/api/v1/policies/{id}/overrides/{override_id}/end` | `{ revision }` | `200 { data: Policy }` |

All POST/PATCH calls send `Content-Type: application/json` via `apiRequest`. No unsupported endpoints (delete, archive, schedules, audit read, evaluation) are called or exposed.

### 2.3 Error Codes

- `422 VALIDATION_ERROR` — bad body/query/id/content-type or override domain not covered by policy.
- `404 NOT_FOUND` — unknown policy or override not belonging to that policy.
- `400 INVALID_OPERATION` — invalid transition or ending an already-ended/expired override.
- `409 CONFLICT` — stale `revision` or live override already exists for that policy and exact domain. Shown with dedicated conflict banner and **Reload Latest Policy** button.

---

## 3. Domain Normalization & Known Limitations

- Frontend trims, lowercases, strips **one** trailing dot (`removesuffix(".")`), preserves `www.`, deduplicates preserving order, rejects schemes/ports/paths/queries/wildcards/`localhost`/IPv4 literals.
- Backend remains authoritative for IDN/punycode conversion (`encode("idna")`).
- Overlap warnings inspect the first 100 active policies (`limit=100&offset=0`); if `meta.total > loaded.length` or that query fails, the UI explicitly warns that overlap verification is incomplete instead of claiming a domain is unblocked.
- `active` means approved and offered to the extension — the backend does not report whether the browser extension has synced or is actively enforcing rules.
- Schedules, policy deletion/archive, audit browsing, and evaluation endpoints remain deferred/out of scope per contract §11.
