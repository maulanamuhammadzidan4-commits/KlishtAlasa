/**
 * PROVISIONAL M5 Policy & Restriction Engine types and data source boundary.
 *
 * IMPORTANT: The backend M5 API contract is NOT yet committed in this
 * repository (as of main @ 9fe603e). Do NOT add HTTP calls or assume endpoint
 * paths here. All UI components depend strictly on this isolated boundary so
 * types, enums, and requests can be reconciled against the committed contract
 * in one place once available.
 *
 * Grounded only in committed documentation:
 * - docs/ROADMAP.md (M5 tasks & acceptance criteria)
 * - docs/ARCHITECTURE.md (policy flow, authority, staleness/bypassability)
 * - docs/DATABASE.md (audit_events conceptual columns)
 * - README.md (initial categories and explicitly out-of-scope games)
 */

import { ApiClientError } from "@/lib/api-client";
import type { ApiListResponse, ApiSuccessResponse } from "@/types/api";

export const POLICY_CONTRACT_STATUS = "pending" as const;

export const POLICY_CONTRACT_PENDING_CODE = "POLICY_CONTRACT_PENDING";

export const POLICY_CONTRACT_PENDING_MESSAGE =
  "The M5 Policy & Restriction Engine backend contract is not yet committed. Changes cannot be persisted and enforcement is not active.";

/** Provisional lifecycle statuses derived from docs/ROADMAP.md M5 tasks. */
export const POLICY_STATUSES = [
  "draft",
  "approved",
  "paused",
  "archived",
] as const;

export type PolicyStatus = (typeof POLICY_STATUSES)[number];

/** Initial distraction categories documented in README.md. */
export const POLICY_CATEGORIES = [
  "social_media",
  "anime",
  "art",
  "other",
] as const;

export type PolicyCategory = (typeof POLICY_CATEGORIES)[number];

/** Provenance of a policy draft (docs/ROADMAP.md: draft/AI-suggested never enforced before approval). */
export const POLICY_ORIGINS = ["user", "ai_suggested"] as const;

export type PolicyOrigin = (typeof POLICY_ORIGINS)[number];

/** Provisional policy evaluation decisions. */
export const EVALUATION_DECISIONS = [
  "allowed",
  "restricted",
  "paused",
  "overridden",
  "not_applicable",
] as const;

export type EvaluationDecision = (typeof EVALUATION_DECISIONS)[number];

/** Sync state disclosed in the UI per docs/ARCHITECTURE.md failure behavior. */
export const EXTENSION_SYNC_STATES = [
  "contract_pending",
  "synced",
  "stale",
  "disconnected",
] as const;

export type ExtensionSyncState = (typeof EXTENSION_SYNC_STATES)[number];

/** Provisional audit event outcomes aligned with docs/DATABASE.md audit_events. */
export const AUDIT_OUTCOMES = ["allowed", "succeeded", "denied", "failed"] as const;

export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export interface PolicyOverride {
  id: string;
  policy_id: string;
  reason: string;
  started_at: string;
  expires_at: string;
  ended_at: string | null;
}

export interface PolicyRecord {
  id: string;
  name: string;
  description: string | null;
  category: PolicyCategory;
  domains: string[];
  status: PolicyStatus;
  origin: PolicyOrigin;
  approved_at: string | null;
  paused_at: string | null;
  archived_at: string | null;
  active_override: PolicyOverride | null;
  created_at: string;
  updated_at: string;
}

export interface PolicySummary {
  contract_status: "pending" | "connected";
  sync_state: ExtensionSyncState;
  last_synced_at: string | null;
  sync_note: string | null;
  approved_active_count: number;
  draft_count: number;
  ai_suggested_draft_count: number;
  paused_count: number;
  active_override_count: number;
  archived_count: number;
}

export interface PolicyEvaluationResult {
  domain: string;
  decision: EvaluationDecision;
  reason: string;
  matched_policy_id: string | null;
  matched_policy_name: string | null;
  policy_status: PolicyStatus | null;
  override_expires_at: string | null;
  sync_state: ExtensionSyncState;
  evaluated_at: string;
}

/** Provisional audit record matching docs/DATABASE.md section 4 conceptual columns. */
export interface PolicyAuditEvent {
  id: string;
  actor_type: string;
  actor_id: string | null;
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  outcome: AuditOutcome;
  occurred_at: string;
  minimal_metadata: Record<string, string | number | boolean | null> | null;
}

export interface PolicyListParams {
  status?: PolicyStatus;
  category?: PolicyCategory;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface AuditListParams {
  action?: string;
  outcome?: AuditOutcome;
  limit?: number;
  offset?: number;
}

export interface CreatePolicyDraftInput {
  name: string;
  category: PolicyCategory;
  domains: string[];
  description?: string | null;
}

export interface UpdatePolicyDraftInput {
  name?: string;
  category?: PolicyCategory;
  domains?: string[];
  description?: string | null;
}

export interface CreatePolicyOverrideInput {
  reason: string;
  duration_minutes: number;
}

export interface PolicyDataSource {
  readonly contractStatus: "pending" | "connected";
  listPolicies(params: PolicyListParams): Promise<ApiListResponse<PolicyRecord>>;
  getPolicy(policyId: string): Promise<ApiSuccessResponse<PolicyRecord>>;
  getSummary(): Promise<ApiSuccessResponse<PolicySummary>>;
  listAuditEvents(
    params: AuditListParams,
  ): Promise<ApiListResponse<PolicyAuditEvent>>;
  evaluateDomain(
    domain: string,
  ): Promise<ApiSuccessResponse<PolicyEvaluationResult>>;
  createPolicyDraft(
    payload: CreatePolicyDraftInput,
  ): Promise<ApiSuccessResponse<PolicyRecord>>;
  updatePolicyDraft(
    policyId: string,
    payload: UpdatePolicyDraftInput,
  ): Promise<ApiSuccessResponse<PolicyRecord>>;
  approvePolicy(policyId: string): Promise<ApiSuccessResponse<PolicyRecord>>;
  pausePolicy(policyId: string): Promise<ApiSuccessResponse<PolicyRecord>>;
  resumePolicy(policyId: string): Promise<ApiSuccessResponse<PolicyRecord>>;
  createOverride(
    policyId: string,
    payload: CreatePolicyOverrideInput,
  ): Promise<ApiSuccessResponse<PolicyRecord>>;
  endOverride(policyId: string): Promise<ApiSuccessResponse<PolicyRecord>>;
  archivePolicy(policyId: string): Promise<ApiSuccessResponse<PolicyRecord>>;
}

function createContractPendingError(): ApiClientError {
  return new ApiClientError(501, {
    code: POLICY_CONTRACT_PENDING_CODE,
    message: POLICY_CONTRACT_PENDING_MESSAGE,
  });
}

/**
 * Default runtime data source while the M5 backend contract is uncommitted.
 * Performs NO network requests to invented endpoints and never claims policy
 * enforcement is active.
 */
export function createContractPendingPolicyDataSource(): PolicyDataSource {
  return {
    contractStatus: "pending",
    async listPolicies(params) {
      return {
        data: [],
        meta: {
          limit: params.limit ?? 20,
          offset: params.offset ?? 0,
          total: 0,
        },
      };
    },
    async getPolicy() {
      throw createContractPendingError();
    },
    async getSummary() {
      return {
        data: {
          contract_status: "pending",
          sync_state: "contract_pending",
          last_synced_at: null,
          sync_note: POLICY_CONTRACT_PENDING_MESSAGE,
          approved_active_count: 0,
          draft_count: 0,
          ai_suggested_draft_count: 0,
          paused_count: 0,
          active_override_count: 0,
          archived_count: 0,
        },
      };
    },
    async listAuditEvents(params) {
      return {
        data: [],
        meta: {
          limit: params.limit ?? 20,
          offset: params.offset ?? 0,
          total: 0,
        },
      };
    },
    async evaluateDomain() {
      throw createContractPendingError();
    },
    async createPolicyDraft() {
      throw createContractPendingError();
    },
    async updatePolicyDraft() {
      throw createContractPendingError();
    },
    async approvePolicy() {
      throw createContractPendingError();
    },
    async pausePolicy() {
      throw createContractPendingError();
    },
    async resumePolicy() {
      throw createContractPendingError();
    },
    async createOverride() {
      throw createContractPendingError();
    },
    async endOverride() {
      throw createContractPendingError();
    },
    async archivePolicy() {
      throw createContractPendingError();
    },
  };
}
