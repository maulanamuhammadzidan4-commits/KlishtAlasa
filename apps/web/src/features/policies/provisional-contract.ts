/**
 * PROVISIONAL M5 Policy & Restriction Engine types and data source boundary.
 *
 * Reconciled against docs/M5_POLICY_CONTRACT.md (v1, feat/policy-engine-backend @ 1207717)
 * EXCEPT for temporary overrides, which are awaiting final backend schema.
 *
 * Do NOT wire live HTTP calls until the backend finalizes the override contract.
 * See docs/M5_FRONTEND_RECONCILIATION.md for full field-by-field notes.
 */

import { ApiClientError } from "@/lib/api-client";
import type { ApiListResponse, ApiSuccessResponse } from "@/types/api";

export const POLICY_CONTRACT_PENDING_CODE = "POLICY_CONTRACT_PENDING";

export const POLICY_CONTRACT_PENDING_MESSAGE =
  "Final M5 API integration is awaiting backend override contract finalization. No backend request was sent.";

/** Backend v1 policy statuses (docs/M5_POLICY_CONTRACT.md §1). */
export const POLICY_STATUSES = ["draft", "active", "paused"] as const;

export type PolicyStatus = (typeof POLICY_STATUSES)[number];

/** Backend v1 rule types (docs/M5_POLICY_CONTRACT.md §2). */
export const POLICY_RULE_TYPES = ["block_domains"] as const;

export type PolicyRuleType = (typeof POLICY_RULE_TYPES)[number];

/** Backend v1 policy creators (docs/M5_POLICY_CONTRACT.md §2). */
export const POLICY_CREATORS = ["user", "ai"] as const;

export type PolicyCreator = (typeof POLICY_CREATORS)[number];

/**
 * Confirmed product decision for temporary override durations (in minutes).
 * Final override endpoint paths and schemas remain pending backend confirmation.
 */
export const OVERRIDE_DURATION_OPTIONS = [5, 15, 30] as const;

export type OverrideDurationMinutes =
  (typeof OVERRIDE_DURATION_OPTIONS)[number];

/**
 * PROVISIONAL override representation pending final backend contract.
 * Scoped to one domain within one policy, with a required reason,
 * 5/15/30-minute duration, automatic expiry, and no effect on other policies.
 */
export interface ProvisionalPolicyOverride {
  domain: string;
  reason: string;
  duration_minutes: OverrideDurationMinutes;
  expires_at: string;
}

export interface BlockDomainsRuleConfig {
  domains: string[];
}

/** Backend v1 Policy object (docs/M5_POLICY_CONTRACT.md §2). */
export interface PolicyRecord {
  id: string;
  name: string;
  description: string | null;
  status: PolicyStatus;
  rule_type: PolicyRuleType;
  rule_config: BlockDomainsRuleConfig;
  rule_config_version: number;
  created_by: PolicyCreator;
  revision: number;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
  /** Provisional client/stub slot — NOT part of v1 backend PolicyRead yet. */
  provisional_overrides?: ProvisionalPolicyOverride[];
}

export interface PolicyListParams {
  status?: PolicyStatus;
  limit?: number;
  offset?: number;
}

export interface CreatePolicyDraftInput {
  name: string;
  description?: string | null;
  rule_type: PolicyRuleType;
  rule_config: BlockDomainsRuleConfig;
}

/**
 * Backend v1 PATCH /policies/{id}.
 * `name`, `rule_type`, and `rule_config` may be omitted but MUST NOT be null.
 */
export interface UpdatePolicyInput {
  revision: number;
  name?: string;
  description?: string | null;
  rule_type?: PolicyRuleType;
  rule_config?: BlockDomainsRuleConfig;
}

export interface PolicyTransitionInput {
  revision: number;
}

/**
 * PROVISIONAL override input matching confirmed product decision.
 * Do NOT assume final field names or HTTP path before backend publishes schema.
 */
export interface ProvisionalCreateOverrideInput {
  domain: string;
  reason: string;
  duration_minutes: OverrideDurationMinutes;
}

export interface PolicyDataSource {
  readonly contractStatus: "pending" | "connected";
  listPolicies(params: PolicyListParams): Promise<ApiListResponse<PolicyRecord>>;
  getPolicy(policyId: string): Promise<ApiSuccessResponse<PolicyRecord>>;
  createPolicyDraft(
    payload: CreatePolicyDraftInput,
  ): Promise<ApiSuccessResponse<PolicyRecord>>;
  updatePolicy(
    policyId: string,
    payload: UpdatePolicyInput,
  ): Promise<ApiSuccessResponse<PolicyRecord>>;
  approvePolicy(
    policyId: string,
    payload: PolicyTransitionInput,
  ): Promise<ApiSuccessResponse<PolicyRecord>>;
  pausePolicy(
    policyId: string,
    payload: PolicyTransitionInput,
  ): Promise<ApiSuccessResponse<PolicyRecord>>;
  resumePolicy(
    policyId: string,
    payload: PolicyTransitionInput,
  ): Promise<ApiSuccessResponse<PolicyRecord>>;
  /** Provisional — awaits finalized backend override schema. */
  createProvisionalOverride(
    policyId: string,
    payload: ProvisionalCreateOverrideInput,
  ): Promise<ApiSuccessResponse<PolicyRecord>>;
}

function createContractPendingError(): ApiClientError {
  return new ApiClientError(501, {
    code: POLICY_CONTRACT_PENDING_CODE,
    message: POLICY_CONTRACT_PENDING_MESSAGE,
  });
}

/**
 * Default runtime data source while awaiting final backend override contract.
 * Performs ZERO network requests and never claims browser enforcement is active.
 */
export function createContractPendingPolicyDataSource(): PolicyDataSource {
  return {
    contractStatus: "pending",
    async listPolicies(params) {
      return {
        data: [],
        meta: {
          limit: params.limit ?? 50,
          offset: params.offset ?? 0,
          total: 0,
        },
      };
    },
    async getPolicy() {
      throw createContractPendingError();
    },
    async createPolicyDraft() {
      throw createContractPendingError();
    },
    async updatePolicy() {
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
    async createProvisionalOverride() {
      throw new ApiClientError(501, {
        code: POLICY_CONTRACT_PENDING_CODE,
        message:
          "Override endpoint and schema are still being finalized by the backend engineer. No override was applied.",
      });
    },
  };
}
