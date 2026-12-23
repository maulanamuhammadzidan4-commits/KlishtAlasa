import {
  OVERRIDE_DURATION_OPTIONS,
  POLICY_RULE_TYPES,
  type CreatePolicyDraftInput,
  type OverrideDurationMinutes,
  type PolicyRecord,
  type PolicyRuleType,
  type ProvisionalCreateOverrideInput,
  type UpdatePolicyInput,
} from "@/features/policies/provisional-contract";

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
  return trimmed.endsWith(".") ? trimmed.slice(0, -1) : trimmed;
}

const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function isValidDomain(domain: string): boolean {
  if (!domain || domain.length > MAX_DOMAIN_LENGTH) {
    return false;
  }
  if (
    domain.includes("://") ||
    domain.includes("/") ||
    domain.includes("?") ||
    domain.includes("#") ||
    domain.includes(":") ||
    domain.includes("*") ||
    /\s/.test(domain)
  ) {
    return false;
  }

  const labels = domain.split(".");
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
  createPayload?: CreatePolicyDraftInput;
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
  allowedDomains: string[],
): {
  errors: OverrideFormErrors;
  payload?: ProvisionalCreateOverrideInput;
} {
  const errors: OverrideFormErrors = {};

  const normalizedDomain = normalizeDomainInput(values.domain);
  if (!normalizedDomain || !allowedDomains.includes(normalizedDomain)) {
    errors.domain = "Select one domain from this policy.";
  }

  const trimmedReason = values.reason.trim();
  if (!trimmedReason) {
    errors.reason = "Provide a reason for the temporary override.";
  } else if (trimmedReason.length > MAX_OVERRIDE_REASON_LENGTH) {
    errors.reason = `Reason must be ${MAX_OVERRIDE_REASON_LENGTH} characters or fewer.`;
  }

  const parsedDuration = Number(values.durationMinutes);
  if (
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
      domain: normalizedDomain,
      reason: trimmedReason,
      duration_minutes: parsedDuration as OverrideDurationMinutes,
    },
  };
}
