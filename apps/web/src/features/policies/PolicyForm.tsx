import { useMemo, useState, type FormEvent } from "react";
import { Info } from "lucide-react";

import { ErrorAlert } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { POLICY_CATEGORY_LABELS } from "@/features/policies/labels";
import {
  POLICY_CATEGORIES,
  type CreatePolicyDraftInput,
  type PolicyRecord,
  type UpdatePolicyDraftInput,
} from "@/features/policies/provisional-contract";
import {
  MAX_POLICY_DESCRIPTION_LENGTH,
  MAX_POLICY_DOMAINS,
  MAX_POLICY_NAME_LENGTH,
  parseDomainsInput,
  validatePolicyForm,
  type PolicyFormErrors,
  type PolicyFormValues,
} from "@/features/policies/validation";

export interface PolicyFormProps {
  mode: "create" | "edit";
  initialPolicy?: PolicyRecord;
  isSubmitting: boolean;
  submitError: Error | null;
  onCreate: (payload: CreatePolicyDraftInput) => Promise<void>;
  onUpdate: (policyId: string, payload: UpdatePolicyDraftInput) => Promise<void>;
  onCancel: () => void;
}

function toInitialValues(policy?: PolicyRecord): PolicyFormValues {
  return {
    name: policy?.name ?? "",
    category: policy?.category ?? "social_media",
    domainsText: policy?.domains.join("\n") ?? "",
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

    const validation = validatePolicyForm(values, mode);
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

  return (
    <form onSubmit={handleSubmit} className="space-y-3" noValidate>
      <ErrorAlert error={submitError} className="px-3 py-2" />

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
          placeholder="e.g. Study block: social feeds"
          aria-invalid={Boolean(errors.name)}
          disabled={isSubmitting}
          required
        />
        {errors.name ? (
          <p className="text-[11px] text-danger-foreground">{errors.name}</p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="policy-category">Category</Label>
        <Select
          id="policy-category"
          name="category"
          value={values.category}
          onChange={(event) => updateField("category", event.target.value)}
          aria-invalid={Boolean(errors.category)}
          disabled={isSubmitting}
        >
          {POLICY_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {POLICY_CATEGORY_LABELS[category]}
            </option>
          ))}
        </Select>
        {errors.category ? (
          <p className="text-[11px] text-danger-foreground">
            {errors.category}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="policy-domains">Target Domains</Label>
          <span className="text-[10px] text-muted-foreground">
            {parsedPreview.domains.length}/{MAX_POLICY_DOMAINS}
          </span>
        </div>
        <Textarea
          id="policy-domains"
          name="domains"
          value={values.domainsText}
          onChange={(event) => updateField("domainsText", event.target.value)}
          placeholder={"youtube.com\nx.com\npinterest.com"}
          aria-invalid={Boolean(errors.domainsText)}
          disabled={isSubmitting}
          rows={4}
          className="font-mono text-xs"
          required
        />
        <p className="text-[10px] text-muted-foreground">
          Enter one domain per line or comma-separated. Lowercased with trailing
          dots removed; <code>www.</code> is preserved as a distinct domain.
        </p>
        {parsedPreview.domains.length > 0 ? (
          <div className="flex flex-wrap gap-1 pt-0.5" aria-label="Normalized domains">
            {parsedPreview.domains.slice(0, 12).map((domain) => (
              <Badge key={domain} variant="outline" className="font-mono text-[10px]">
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
          <Label htmlFor="policy-description">Description / Rationale</Label>
          <span className="text-[10px] text-muted-foreground">
            {values.description.trim().length}/{MAX_POLICY_DESCRIPTION_LENGTH}
          </span>
        </div>
        <Textarea
          id="policy-description"
          name="description"
          value={values.description}
          onChange={(event) => updateField("description", event.target.value)}
          placeholder="Optional note describing why this restriction exists..."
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

      <div className="flex items-start gap-2 rounded-md border bg-muted/30 px-2.5 py-2 text-[11px] text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          {mode === "create"
            ? "New policies are saved as drafts and are never enforced until you explicitly approve them."
            : "Saving edits updates the policy definition. Review approval status before expecting extension changes."}
        </span>
      </div>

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
              : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
