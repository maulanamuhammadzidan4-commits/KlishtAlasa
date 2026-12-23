/**
 * M5 Policy & Restriction Engine domain types matching the finalized backend
 * contract at docs/M5_POLICY_CONTRACT.md (v1, commit 51407e1).
 */

export const POLICY_STATUSES = ["draft", "active", "paused"] as const;

export type PolicyStatus = (typeof POLICY_STATUSES)[number];

export const POLICY_RULE_TYPES = ["block_domains"] as const;

export type PolicyRuleType = (typeof POLICY_RULE_TYPES)[number];

export const POLICY_CREATORS = ["user", "ai"] as const;

export type PolicyCreator = (typeof POLICY_CREATORS)[number];

export const OVERRIDE_DURATION_OPTIONS = [5, 15, 30] as const;

export type OverrideDurationMinutes =
  (typeof OVERRIDE_DURATION_OPTIONS)[number];

export interface BlockDomainsRuleConfig {
  domains: string[];
}

export interface PolicyOverride {
  id: string;
  domain: string;
  reason: string;
  duration_minutes: OverrideDurationMinutes;
  created_at: string;
  expires_at: string;
}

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
  active_overrides: PolicyOverride[];
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PolicyListParams {
  status?: PolicyStatus;
  limit?: number;
  offset?: number;
}

export interface CreatePolicyInput {
  name: string;
  description?: string | null;
  rule_type: PolicyRuleType;
  rule_config: BlockDomainsRuleConfig;
}

/**
 * PATCH /api/v1/policies/{id}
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

/** POST /api/v1/policies/{id}/overrides */
export interface CreatePolicyOverrideInput {
  revision: number;
  domain: string;
  reason: string;
  duration_minutes: OverrideDurationMinutes;
}

/** POST /api/v1/policies/{id}/overrides/{override_id}/end */
export interface EndPolicyOverrideInput {
  revision: number;
}
