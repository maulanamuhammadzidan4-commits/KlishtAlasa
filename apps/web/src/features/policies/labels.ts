import type {
  PolicyCreator,
  PolicyRecord,
  PolicyRuleType,
  PolicyStatus,
} from "@/features/policies/provisional-contract";

export const POLICY_STATUS_LABELS: Record<PolicyStatus, string> = {
  draft: "Draft",
  active: "Active",
  paused: "Paused",
};

export const POLICY_RULE_TYPE_LABELS: Record<PolicyRuleType, string> = {
  block_domains: "Block domains",
};

export const POLICY_CREATOR_LABELS: Record<PolicyCreator, string> = {
  user: "User",
  ai: "AI-suggested",
};

/** Games explicitly listed as out of scope for blocking in README.md. */
export const OUT_OF_SCOPE_GAMES = [
  "Uma Musume Pretty Derby",
  "Riichi City",
  "Minecraft",
] as const;

/**
 * Per docs/M5_POLICY_CONTRACT.md §9:
 * - `draft` must be labelled "Not enforced".
 * - `active` means approved and offered to the extension, NOT proof of browser enforcement.
 */
export function getPolicyDeliveryLabel(policy: PolicyRecord): string {
  if (policy.status === "draft") {
    return "Not enforced";
  }
  if (policy.status === "paused") {
    return "Paused — not offered";
  }
  return "Approved — offered to extension";
}

export function formatPolicyTimestamp(isoString: string | null): string {
  if (!isoString) {
    return "—";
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
