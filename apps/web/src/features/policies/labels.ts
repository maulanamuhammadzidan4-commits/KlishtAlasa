import type {
  AuditOutcome,
  EvaluationDecision,
  ExtensionSyncState,
  PolicyCategory,
  PolicyOrigin,
  PolicyRecord,
  PolicyStatus,
} from "@/features/policies/provisional-contract";

export const POLICY_STATUS_LABELS: Record<PolicyStatus, string> = {
  draft: "Draft",
  approved: "Approved",
  paused: "Paused",
  archived: "Archived",
};

export const POLICY_CATEGORY_LABELS: Record<PolicyCategory, string> = {
  social_media: "Social media",
  anime: "Anime",
  art: "Art",
  other: "Other",
};

export const POLICY_ORIGIN_LABELS: Record<PolicyOrigin, string> = {
  user: "User draft",
  ai_suggested: "AI-suggested",
};

export const EVALUATION_DECISION_LABELS: Record<EvaluationDecision, string> = {
  allowed: "Allowed",
  restricted: "Restricted",
  paused: "Paused (not enforced)",
  overridden: "Temporarily overridden",
  not_applicable: "Not applicable",
};

export const EXTENSION_SYNC_STATE_LABELS: Record<ExtensionSyncState, string> = {
  contract_pending: "Contract pending",
  synced: "Synced",
  stale: "Stale",
  disconnected: "Disconnected",
};

export const AUDIT_OUTCOME_LABELS: Record<AuditOutcome, string> = {
  allowed: "Allowed",
  succeeded: "Succeeded",
  denied: "Denied",
  failed: "Failed",
};

/** Games explicitly listed as out of scope for blocking in README.md. */
export const OUT_OF_SCOPE_GAMES = [
  "Uma Musume Pretty Derby",
  "Riichi City",
  "Minecraft",
] as const;

export function isPolicyEnforced(policy: PolicyRecord): boolean {
  return policy.status === "approved" && policy.active_override === null;
}

export function getPolicyEnforcementLabel(policy: PolicyRecord): string {
  if (policy.status === "draft") {
    return "Not enforced";
  }
  if (policy.status === "paused") {
    return "Paused";
  }
  if (policy.status === "archived") {
    return "Archived";
  }
  if (policy.active_override) {
    return "Overridden";
  }
  return "Eligible for enforcement";
}

export function formatPolicyTimestamp(isoString: string | null): string {
  if (!isoString) {
    return "Never";
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatOverrideDuration(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder === 0 ? `${hours} hr` : `${hours} hr ${remainder} min`;
}
