import { useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, Info, RefreshCw } from "lucide-react";

import { ErrorAlert } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { POLICY_RULE_TYPE_LABELS } from "@/features/policies/labels";
import {
  doesEditChangeRule,
  MAX_POLICY_DESCRIPTION_LENGTH,
  MAX_POLICY_DOMAINS,
  MAX_POLICY_NAME_LENGTH,
  parseDomainsInput,
  validatePolicyForm,
  type PolicyFormErrors,
  type PolicyFormValues,
} from "@/features/policies/validation";
import { ApiClientError } from "@/lib/api-client";
import {
  POLICY_RULE_TYPES,
  type CreatePolicyInput,
  type PolicyRecord,
  type UpdatePolicyInput,
} from "@/types/policies";

export interface PolicyFormProps {
  mode: "create" | "edit";
  initialPolicy?: PolicyRecord;
  isSubmitting: boolean;
  submitError: Error | null;
  onCreate: (payload: CreatePolicyInput) => Promise<void>;
  onUpdate: (policyId: string, payload: UpdatePolicyInput) => Promise<void>;
  onReloadPolicy?: (policyId: string) => Promise<void>;
  onCancel: () => void;
}

function toInitialValues(policy?: PolicyRecord): PolicyFormValues {
  return {
    name: policy?.name ?? "",
    ruleType: policy?.rule_type ?? "block_domains",
    domainsText: policy?.rule_config.domains.join("\n") ?? "",
    description: policy?.description ?? "",
  };
}

export function PolicyForm({
  mode,
  initialPolicy,
  isSubmitting,
  submitError,
  onCreate,
  onUpdate,
  onReloadPolicy,
  onCancel,
}: PolicyFormProps) {
  const [values, setValues] = useState<PolicyFormValues>(() =>
    toInitialValues(initialPolicy),
  );
  const [errors, setErrors] = useState<PolicyFormErrors>({});

  const parsedPreview = useMemo(
    () => parseDomainsInput(values.domainsText),
    [values.domainsText],
  );

  const isConflict =
    submitError instanceof ApiClientError && submitError.status === 409;

  const isEditingApprovedRule =
    mode === "edit" &&
    initialPolicy !== undefined &&
    (initialPolicy.status === "active" || initialPolicy.status === "paused") &&
    doesEditChangeRule(initialPolicy, values);

  const isEditingApprovedMetadataOnly =
    mode === "edit" &&
    initialPolicy !== undefined &&
    (initialPolicy.status === "active" || initialPolicy.status === "paused") &&
    !isEditingApprovedRule;

  function updateField<K extends keyof PolicyFormValues>(
    field: K,
    nextValue: PolicyFormValues[K],
  ) {
    setValues((prev) => ({ ...prev, [field]: nextValue }));
    setErrors((prev) => {
      if (!prev[field] && !prev.form) {
        return prev;
      }
      const next = { ...prev };
      delete next[field];
      delete next.form;
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const validation =
      mode === "create"
        ? validatePolicyForm(values, { mode: "create" })
        : validatePolicyForm(values, {
            mode: "edit",
            initialPolicy: initialPolicy as PolicyRecord,
          });

    if (Object.keys(validation.errors).length > 0) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});

    if (mode === "create" && validation.createPayload) {
      await onCreate(validation.createPayload);
      return;
    }

    if (mode === "edit" && initialPolicy && validation.updatePayload) {
      await onUpdate(initialPolicy.id, validation.updatePayload);
    }
  }

  const liveOverrideCount = initialPolicy?.active_overrides.length ?? 0;

  return (
    <form onSubmit={handleSubmit} className="space-y-3" noValidate>
      {isConflict && initialPolicy && onReloadPolicy ? (
        <div
          role="alert"
          className="space-y-2 rounded-md border border-warning-border bg-warning-surface p-2.5 text-xs text-warning-foreground"
        >
          <p className="font-medium">Revision conflict (409)</p>
          <p className="text-[11px]">
            {submitError.message ||
              `This policy was changed since revision ${initialPolicy.revision}. Reload the latest version before saving again.`}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSubmitting}
            onClick={() => void onReloadPolicy(initialPolicy.id)}
          >
            <RefreshCw />
            Reload Latest Policy
          </Button>
        </div>
      ) : (
        <ErrorAlert error={submitError} className="px-3 py-2" />
      )}

      {mode === "edit" && initialPolicy ? (
        <p className="text-[11px] text-muted-foreground">
          Editing revision{" "}
          <span className="font-mono font-medium text-foreground">
            {initialPolicy.revision}
          </span>{" "}
          (status:{" "}
          <span className="font-medium text-foreground">
            {initialPolicy.status}
          </span>
          )
        </p>
      ) : null}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="policy-name">Policy Name</Label>
          <span className="text-[10px] text-muted-foreground">
            {values.name.trim().length}/{MAX_POLICY_NAME_LENGTH}
          </span>
        </div>
        <Input
          id="policy-name"
          name="name"
          value={values.name}
          onChange={(event) => updateField("name", event.target.value)}
          placeholder="e.g. Focus"
          aria-invalid={Boolean(errors.name)}
          disabled={isSubmitting}
          required
        />
        {errors.name ? (
          <p className="text-[11px] text-danger-foreground">{errors.name}</p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="policy-rule-type">Rule Type</Label>
        <Select
          id="policy-rule-type"
          name="rule_type"
          value={values.ruleType}
          onChange={(event) => updateField("ruleType", event.target.value)}
          aria-invalid={Boolean(errors.ruleType)}
          disabled={isSubmitting}
        >
          {POLICY_RULE_TYPES.map((ruleType) => (
            <option key={ruleType} value={ruleType}>
              {POLICY_RULE_TYPE_LABELS[ruleType]}
            </option>
          ))}
        </Select>
        {errors.ruleType ? (
          <p className="text-[11px] text-danger-foreground">
            {errors.ruleType}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="policy-domains">Blocked Domains</Label>
          <span className="text-[10px] text-muted-foreground">
            {parsedPreview.domains.length}/{MAX_POLICY_DOMAINS}
          </span>
        </div>
        <Textarea
          id="policy-domains"
          name="domains"
          value={values.domainsText}
          onChange={(event) => updateField("domainsText", event.target.value)}
          placeholder={"youtube.com\nx.com"}
          aria-invalid={Boolean(errors.domainsText)}
          disabled={isSubmitting}
          rows={4}
          className="font-mono text-xs"
          required
        />
        <p className="text-[10px] text-muted-foreground">
          Bare hostnames, one per line or comma-separated. Lowercased with one
          trailing dot removed; <code>www.</code> is preserved. Duplicates are
          removed keeping order. Blocking a domain also covers its subdomains.
          IDN/punycode conversion runs on the backend.
        </p>
        {parsedPreview.deduplicatedCount > 0 ? (
          <p className="text-[10px] text-muted-foreground">
            {parsedPreview.deduplicatedCount} duplicate{" "}
            {parsedPreview.deduplicatedCount === 1 ? "entry" : "entries"} will
            be removed while keeping order.
          </p>
        ) : null}
        {parsedPreview.domains.length > 0 ? (
          <div
            className="flex flex-wrap gap-1 pt-0.5"
            aria-label="Normalized domains"
          >
            {parsedPreview.domains.slice(0, 12).map((domain) => (
              <Badge
                key={domain}
                variant="outline"
                className="font-mono text-[10px]"
              >
                {domain}
              </Badge>
            ))}
            {parsedPreview.domains.length > 12 ? (
              <Badge variant="muted" className="text-[10px]">
                +{parsedPreview.domains.length - 12} more
              </Badge>
            ) : null}
          </div>
        ) : null}
        {errors.domainsText ? (
          <p className="text-[11px] text-danger-foreground">
            {errors.domainsText}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="policy-description">Description</Label>
          <span className="text-[10px] text-muted-foreground">
            {values.description.trim().length}/{MAX_POLICY_DESCRIPTION_LENGTH}
          </span>
        </div>
        <Textarea
          id="policy-description"
          name="description"
          value={values.description}
          onChange={(event) => updateField("description", event.target.value)}
          placeholder="Optional note explaining this policy..."
          aria-invalid={Boolean(errors.description)}
          disabled={isSubmitting}
          rows={3}
        />
        {errors.description ? (
          <p className="text-[11px] text-danger-foreground">
            {errors.description}
          </p>
        ) : null}
      </div>

      {isEditingApprovedRule ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-surface px-2.5 py-2 text-[11px] text-warning-foreground"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            <strong>Rule change resets approval:</strong> saving changes to the
            rule type or domains on{" "}
            {initialPolicy.status === "active" ? "an active" : "a paused"}{" "}
            policy returns it to <strong>Draft</strong>, clears its approval
            timestamp, and stops offering it to the browser extension until you
            approve it again.
            {liveOverrideCount > 0
              ? ` Its ${liveOverrideCount} active ${liveOverrideCount === 1 ? "override" : "overrides"} will also end and will not be revived on re-approval.`
              : ""}
          </span>
        </div>
      ) : isEditingApprovedMetadataOnly ? (
        <div className="flex items-start gap-2 rounded-md border bg-muted/30 px-2.5 py-2 text-[11px] text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Editing only the name or description keeps this policy{" "}
            <strong>{initialPolicy.status}</strong> and preserves its approval
            {liveOverrideCount > 0 ? " and active overrides" : ""}.
          </span>
        </div>
      ) : (
        <div className="flex items-start gap-2 rounded-md border bg-muted/30 px-2.5 py-2 text-[11px] text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            New policies are saved as <strong>Draft</strong> and are never
            enforced until you explicitly approve them.
          </span>
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onCancel}
          disabled={isSubmitting}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={isSubmitting}>
          {isSubmitting
            ? mode === "create"
              ? "Saving draft..."
              : "Saving..."
            : mode === "create"
              ? "Save Draft"
              : isEditingApprovedRule
                ? "Save & Return to Draft"
                : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
