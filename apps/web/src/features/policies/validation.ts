import {
  OVERRIDE_DURATION_OPTIONS,
  POLICY_RULE_TYPES,
  type CreatePolicyInput,
  type CreatePolicyOverrideInput,
  type OverrideDurationMinutes,
  type PolicyOverride,
  type PolicyRecord,
  type PolicyRuleType,
  type UpdatePolicyInput,
} from "@/types/policies";

export const MAX_POLICY_NAME_LENGTH = 120;
export const MAX_POLICY_DESCRIPTION_LENGTH = 2000;
export const MAX_POLICY_DOMAINS = 100;
export const MAX_DOMAIN_LENGTH = 253;
export const MAX_OVERRIDE_REASON_LENGTH = 500;

export interface PolicyFormValues {
  name: string;
  ruleType: string;
  domainsText: string;
  description: string;
}

export type PolicyFormField = keyof PolicyFormValues | "form";
export type PolicyFormErrors = Partial<Record<PolicyFormField, string>>;

export interface OverrideFormValues {
  domain: string;
  reason: string;
  durationMinutes: string;
}

export type OverrideFormErrors = Partial<
  Record<keyof OverrideFormValues, string>
>;

/**
 * Normalize one domain entry to match backend `normalize_domain`:
 * - trim whitespace
 * - lowercase
 * - strip ONE trailing dot (`removesuffix(".")`)
 * - preserve `www.` prefix
 *
 * Full IDN/punycode conversion (`encode("idna")`) is performed authoritatively
 * by the backend.
 */
export function normalizeDomainInput(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  const withoutTrailingDot = trimmed.endsWith(".")
    ? trimmed.slice(0, -1)
    : trimmed;
  if (
    !withoutTrailingDot ||
    Array.from(withoutTrailingDot).every(
      (character) => (character.codePointAt(0) ?? 0) <= 0x7f,
    )
  ) {
    return withoutTrailingDot;
  }
  if (
    withoutTrailingDot.includes("://") ||
    withoutTrailingDot.includes("/") ||
    withoutTrailingDot.includes("?") ||
    withoutTrailingDot.includes("#") ||
    withoutTrailingDot.includes("%") ||
    withoutTrailingDot.includes(":") ||
    withoutTrailingDot.includes("@") ||
    withoutTrailingDot.includes("*") ||
    /\s/.test(withoutTrailingDot)
  ) {
    return withoutTrailingDot;
  }

  try {
    const parsed = new URL(`http://${withoutTrailingDot}`);
    return parsed.hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return withoutTrailingDot;
  }
}

const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function isValidDomain(domain: string): boolean {
  const normalized = normalizeDomainInput(domain);
  if (!normalized || normalized.length > MAX_DOMAIN_LENGTH) {
    return false;
  }
  if (
    normalized.includes("://") ||
    normalized.includes("/") ||
    normalized.includes("?") ||
    normalized.includes("#") ||
    normalized.includes("%") ||
    normalized.includes(":") ||
    normalized.includes("@") ||
    normalized.includes("*") ||
    /\s/.test(normalized)
  ) {
    return false;
  }

  const labels = normalized.split(".");
  if (labels.length < 2) {
    return false;
  }
  if (!labels.every((label) => DOMAIN_LABEL_PATTERN.test(label))) {
    return false;
  }
  // Reject IPv4 literals and numeric TLDs (matches backend `labels[-1].isdigit()`).
  const lastLabel = labels[labels.length - 1];
  if (/^\d+$/.test(lastLabel)) {
    return false;
  }
  return true;
}

/**
 * Matches backend `is_blocked`: a host is covered when it equals a rule
 * domain or is a subdomain of it. A parent of a rule domain is not covered.
 */
export function isDomainCoveredBy(
  host: string,
  domains: readonly string[],
): boolean {
  return domains.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
}

/**
 * Per docs/M5_POLICY_CONTRACT.md §4: an override is live while `now < expires_at`.
 * At `expires_at` exactly, it is expired.
 */
export function isOverrideLive(
  override: Pick<PolicyOverride, "expires_at">,
  nowMs: number = Date.now(),
): boolean {
  const expiresMs = Date.parse(override.expires_at);
  return Number.isFinite(expiresMs) && nowMs < expiresMs;
}

export function getNextOverrideExpiryMs(
  overrides: readonly PolicyOverride[],
  nowMs: number = Date.now(),
): number | null {
  let soonest: number | null = null;
  for (const override of overrides) {
    const expiresMs = Date.parse(override.expires_at);
    if (!Number.isFinite(expiresMs)) {
      continue;
    }
    if (expiresMs <= nowMs) {
      return expiresMs;
    }
    if (soonest === null || expiresMs < soonest) {
      soonest = expiresMs;
    }
  }
  return soonest;
}

export interface PolicyDomainOverlap {
  policy: PolicyRecord;
  /**
   * - `blocking`: other active policy covers `domain` and has no live override for it.
   * - `overridden`: other active policy covers `domain` but currently has a live override covering it.
   * - `subdomain`: other active policy covers one or more subdomains of `domain`.
   */
  kind: "blocking" | "overridden" | "subdomain";
  matchingOverrideExpiresAt?: string;
  subdomains?: string[];
}

export function findOverlappingActivePolicies(
  policyId: string,
  targetDomain: string,
  activePolicies: readonly PolicyRecord[],
  nowMs: number = Date.now(),
): PolicyDomainOverlap[] {
  const normalized = normalizeDomainInput(targetDomain);
  if (!isValidDomain(normalized)) {
    return [];
  }

  const overlaps: PolicyDomainOverlap[] = [];

  for (const other of activePolicies) {
    if (other.id === policyId || other.status !== "active") {
      continue;
    }

    if (isDomainCoveredBy(normalized, other.rule_config.domains)) {
      const coveringOverride = other.active_overrides.find(
        (item) =>
          isOverrideLive(item, nowMs) &&
          isDomainCoveredBy(normalized, [item.domain]),
      );
      if (coveringOverride) {
        overlaps.push({
          policy: other,
          kind: "overridden",
          matchingOverrideExpiresAt: coveringOverride.expires_at,
        });
      } else {
        overlaps.push({ policy: other, kind: "blocking" });
      }
      continue;
    }

    const coveredSubdomains = other.rule_config.domains.filter((domain) =>
      domain.endsWith(`.${normalized}`),
    );
    if (coveredSubdomains.length > 0) {
      const overriddenSubdomains: string[] = [];
      const blockingSubdomains: string[] = [];
      let matchingOverrideExpiresAt: string | undefined;

      for (const subdomain of coveredSubdomains) {
        const coveringOverride = other.active_overrides
          .filter(
            (item) =>
              isOverrideLive(item, nowMs) &&
              isDomainCoveredBy(subdomain, [normalizeDomainInput(item.domain)]),
          )
          .sort(
            (left, right) =>
              Date.parse(left.expires_at) - Date.parse(right.expires_at),
          )[0];

        if (coveringOverride) {
          overriddenSubdomains.push(subdomain);
          if (
            matchingOverrideExpiresAt === undefined ||
            Date.parse(coveringOverride.expires_at) <
              Date.parse(matchingOverrideExpiresAt)
          ) {
            matchingOverrideExpiresAt = coveringOverride.expires_at;
          }
        } else {
          blockingSubdomains.push(subdomain);
        }
      }

      if (overriddenSubdomains.length > 0) {
        overlaps.push({
          policy: other,
          kind: "overridden",
          subdomains: overriddenSubdomains,
          matchingOverrideExpiresAt,
        });
      }
      if (blockingSubdomains.length > 0) {
        overlaps.push({
          policy: other,
          kind: "subdomain",
          subdomains: blockingSubdomains,
        });
      }
    }
  }

  return overlaps;
}

export interface ParsedDomainsResult {
  domains: string[];
  invalidEntries: string[];
  deduplicatedCount: number;
}

/**
 * Parse comma/newline-separated domain input.
 * Duplicates after normalization are removed while preserving order
 * (matching backend `BlockDomainsConfig._normalize`).
 */
export function parseDomainsInput(raw: string): ParsedDomainsResult {
  const tokens = raw
    .split(/[\n,]+/)
    .map((token) => normalizeDomainInput(token))
    .filter((token) => token.length > 0);

  const seen = new Set<string>();
  const domains: string[] = [];
  const invalidEntries: string[] = [];
  let deduplicatedCount = 0;

  for (const token of tokens) {
    if (!isValidDomain(token)) {
      invalidEntries.push(token);
      continue;
    }
    if (seen.has(token)) {
      deduplicatedCount += 1;
      continue;
    }
    seen.add(token);
    domains.push(token);
  }

  return { domains, invalidEntries, deduplicatedCount };
}

export function doesEditChangeRule(
  initialPolicy: PolicyRecord,
  values: PolicyFormValues,
): boolean {
  if (values.ruleType !== initialPolicy.rule_type) {
    return true;
  }
  const parsed = parseDomainsInput(values.domainsText);
  if (parsed.invalidEntries.length > 0) {
    return true;
  }
  const original = initialPolicy.rule_config.domains;
  if (parsed.domains.length !== original.length) {
    return true;
  }
  return parsed.domains.some((domain, index) => domain !== original[index]);
}

export function validatePolicyForm(
  values: PolicyFormValues,
  options: { mode: "create" } | { mode: "edit"; initialPolicy: PolicyRecord },
): {
  errors: PolicyFormErrors;
  createPayload?: CreatePolicyInput;
  updatePayload?: UpdatePolicyInput;
} {
  const errors: PolicyFormErrors = {};

  const trimmedName = values.name.trim();
  if (!trimmedName) {
    errors.name = "Policy name is required.";
  } else if (trimmedName.length > MAX_POLICY_NAME_LENGTH) {
    errors.name = `Policy name must be ${MAX_POLICY_NAME_LENGTH} characters or fewer.`;
  }

  if (!POLICY_RULE_TYPES.includes(values.ruleType as PolicyRuleType)) {
    errors.ruleType = "Select a valid rule type.";
  }

  const parsedDomains = parseDomainsInput(values.domainsText);
  if (parsedDomains.invalidEntries.length > 0) {
    const sample = parsedDomains.invalidEntries.slice(0, 3).join(", ");
    errors.domainsText = `Enter valid bare domain names without schemes, ports, paths, wildcards, or IP addresses (invalid: ${sample}).`;
  } else if (parsedDomains.domains.length === 0) {
    errors.domainsText = "Add at least one valid domain.";
  } else if (parsedDomains.domains.length > MAX_POLICY_DOMAINS) {
    errors.domainsText = `A policy can include at most ${MAX_POLICY_DOMAINS} domains.`;
  }

  const trimmedDescription = values.description.trim();
  if (trimmedDescription.length > MAX_POLICY_DESCRIPTION_LENGTH) {
    errors.description = `Description must be ${MAX_POLICY_DESCRIPTION_LENGTH} characters or fewer.`;
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }

  const descriptionValue = trimmedDescription || null;

  if (options.mode === "create") {
    return {
      errors,
      createPayload: {
        name: trimmedName,
        description: descriptionValue,
        rule_type: values.ruleType as PolicyRuleType,
        rule_config: { domains: parsedDomains.domains },
      },
    };
  }

  const initial = options.initialPolicy;
  const updatePayload: UpdatePolicyInput = {
    revision: initial.revision,
  };

  if (trimmedName !== initial.name) {
    updatePayload.name = trimmedName;
  }
  if (descriptionValue !== initial.description) {
    updatePayload.description = descriptionValue;
  }
  if (values.ruleType !== initial.rule_type) {
    updatePayload.rule_type = values.ruleType as PolicyRuleType;
  }

  const domainsChanged =
    parsedDomains.domains.length !== initial.rule_config.domains.length ||
    parsedDomains.domains.some(
      (domain, index) => domain !== initial.rule_config.domains[index],
    );
  if (domainsChanged) {
    updatePayload.rule_config = { domains: parsedDomains.domains };
  }

  return { errors, updatePayload };
}

export function validateOverrideForm(
  values: OverrideFormValues,
  policyDomains: readonly string[],
  revision: number,
): {
  errors: OverrideFormErrors;
  payload?: CreatePolicyOverrideInput;
} {
  const errors: OverrideFormErrors = {};

  const normalizedDomain = normalizeDomainInput(values.domain);
  if (!normalizedDomain) {
    errors.domain = "Enter or select a domain covered by this policy.";
  } else if (!isValidDomain(normalizedDomain)) {
    errors.domain =
      "Enter a valid bare domain name without schemes, ports, paths, wildcards, or IP addresses.";
  } else if (!isDomainCoveredBy(normalizedDomain, policyDomains)) {
    errors.domain =
      "Domain must match or be a subdomain of a domain blocked by this policy.";
  }

  const trimmedReason = values.reason.trim();
  if (!trimmedReason) {
    errors.reason = "Provide a reason for the temporary override.";
  } else if (trimmedReason.length > MAX_OVERRIDE_REASON_LENGTH) {
    errors.reason = `Reason must be ${MAX_OVERRIDE_REASON_LENGTH} characters or fewer.`;
  }

  const parsedDuration = Number(values.durationMinutes);
  if (
    !Number.isInteger(parsedDuration) ||
    !OVERRIDE_DURATION_OPTIONS.includes(
      parsedDuration as OverrideDurationMinutes,
    )
  ) {
    errors.durationMinutes = "Select 5, 15, or 30 minutes.";
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }

  return {
    errors,
    payload: {
      revision,
      domain: normalizedDomain,
      reason: trimmedReason,
      duration_minutes: parsedDuration as OverrideDurationMinutes,
    },
  };
}
