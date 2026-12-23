import {
  POLICY_CATEGORIES,
  type CreatePolicyDraftInput,
  type CreatePolicyOverrideInput,
  type PolicyCategory,
  type UpdatePolicyDraftInput,
} from "@/features/policies/provisional-contract";

export const MAX_POLICY_NAME_LENGTH = 120;
export const MAX_POLICY_DESCRIPTION_LENGTH = 1000;
export const MAX_POLICY_DOMAINS = 50;
export const MAX_DOMAIN_LENGTH = 253;
export const MIN_OVERRIDE_DURATION_MINUTES = 1;
export const MAX_OVERRIDE_DURATION_MINUTES = 1440;
export const MAX_OVERRIDE_REASON_LENGTH = 500;

export interface PolicyFormValues {
  name: string;
  category: string;
  domainsText: string;
  description: string;
}

export type PolicyFormField = keyof PolicyFormValues | "form";
export type PolicyFormErrors = Partial<Record<PolicyFormField, string>>;

export interface OverrideFormValues {
  reason: string;
  durationMinutes: string;
}

export type OverrideFormErrors = Partial<
  Record<keyof OverrideFormValues, string>
>;

/**
 * Normalize a single domain entry following docs/API.md conventions:
 * lowercase, trim whitespace, remove trailing dot; preserve `www.` prefix.
 */
export function normalizeDomainInput(raw: string): string {
  let normalized = raw.trim().toLowerCase();
  while (normalized.endsWith(".")) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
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
  return labels.every((label) => DOMAIN_LABEL_PATTERN.test(label));
}

export interface ParsedDomainsResult {
  domains: string[];
  invalidEntries: string[];
  duplicateEntries: string[];
}

export function parseDomainsInput(raw: string): ParsedDomainsResult {
  const tokens = raw
    .split(/[\n,]+/)
    .map((token) => normalizeDomainInput(token))
    .filter((token) => token.length > 0);

  const seen = new Set<string>();
  const domains: string[] = [];
  const invalidEntries: string[] = [];
  const duplicateEntries: string[] = [];

  for (const token of tokens) {
    if (!isValidDomain(token)) {
      invalidEntries.push(token);
      continue;
    }
    if (seen.has(token)) {
      duplicateEntries.push(token);
      continue;
    }
    seen.add(token);
    domains.push(token);
  }

  return { domains, invalidEntries, duplicateEntries };
}

export function validatePolicyForm(
  values: PolicyFormValues,
  mode: "create" | "edit",
): {
  errors: PolicyFormErrors;
  createPayload?: CreatePolicyDraftInput;
  updatePayload?: UpdatePolicyDraftInput;
} {
  const errors: PolicyFormErrors = {};

  const trimmedName = values.name.trim();
  if (!trimmedName) {
    errors.name = "Policy name is required.";
  } else if (trimmedName.length > MAX_POLICY_NAME_LENGTH) {
    errors.name = `Policy name must be ${MAX_POLICY_NAME_LENGTH} characters or fewer.`;
  }

  if (!POLICY_CATEGORIES.includes(values.category as PolicyCategory)) {
    errors.category = "Select a valid distraction category.";
  }

  const parsedDomains = parseDomainsInput(values.domainsText);
  if (parsedDomains.invalidEntries.length > 0) {
    const sample = parsedDomains.invalidEntries.slice(0, 3).join(", ");
    errors.domainsText = `Enter valid exact domains without protocols, paths, ports, or wildcards (invalid: ${sample}).`;
  } else if (parsedDomains.duplicateEntries.length > 0) {
    const sample = parsedDomains.duplicateEntries.slice(0, 3).join(", ");
    errors.domainsText = `Remove duplicate domain entries (${sample}).`;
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

  const payload = {
    name: trimmedName,
    category: values.category as PolicyCategory,
    domains: parsedDomains.domains,
    description: trimmedDescription || null,
  };

  if (mode === "create") {
    return { errors, createPayload: payload };
  }

  return { errors, updatePayload: payload };
}

export function validateOverrideForm(values: OverrideFormValues): {
  errors: OverrideFormErrors;
  payload?: CreatePolicyOverrideInput;
} {
  const errors: OverrideFormErrors = {};

  const trimmedReason = values.reason.trim();
  if (!trimmedReason) {
    errors.reason = "Provide a brief reason for the temporary override.";
  } else if (trimmedReason.length > MAX_OVERRIDE_REASON_LENGTH) {
    errors.reason = `Reason must be ${MAX_OVERRIDE_REASON_LENGTH} characters or fewer.`;
  }

  const parsedDuration = Number(values.durationMinutes);
  if (
    !values.durationMinutes.trim() ||
    !Number.isInteger(parsedDuration) ||
    parsedDuration < MIN_OVERRIDE_DURATION_MINUTES ||
    parsedDuration > MAX_OVERRIDE_DURATION_MINUTES
  ) {
    errors.durationMinutes = `Duration must be a whole number between ${MIN_OVERRIDE_DURATION_MINUTES} and ${MAX_OVERRIDE_DURATION_MINUTES} minutes.`;
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }

  return {
    errors,
    payload: {
      reason: trimmedReason,
      duration_minutes: parsedDuration,
    },
  };
}

export function validateEvaluationDomain(raw: string): {
  domain?: string;
  error?: string;
} {
  const normalized = normalizeDomainInput(raw);
  if (!normalized) {
    return { error: "Enter a domain to evaluate." };
  }
  if (!isValidDomain(normalized)) {
    return {
      error:
        "Enter a valid domain without protocol, path, port, or wildcard (for example, youtube.com).",
    };
  }
  return { domain: normalized };
}
