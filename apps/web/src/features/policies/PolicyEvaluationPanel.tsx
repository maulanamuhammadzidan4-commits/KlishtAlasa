import { useState, type FormEvent } from "react";
import { Loader2, Search } from "lucide-react";

import { EmptyPanelState, ErrorAlert } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  EVALUATION_DECISION_LABELS,
  EXTENSION_SYNC_STATE_LABELS,
  formatPolicyTimestamp,
  POLICY_STATUS_LABELS,
} from "@/features/policies/labels";
import type { PolicyEvaluationResult } from "@/features/policies/provisional-contract";
import { validateEvaluationDomain } from "@/features/policies/validation";

export interface PolicyEvaluationPanelProps {
  result: PolicyEvaluationResult | null;
  isEvaluating: boolean;
  error: Error | null;
  onEvaluate: (domain: string) => Promise<void>;
}

export function PolicyEvaluationPanel({
  result,
  isEvaluating,
  error,
  onEvaluate,
}: PolicyEvaluationPanelProps) {
  const [domainInput, setDomainInput] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateEvaluationDomain(domainInput);
    if (validation.error || !validation.domain) {
      setValidationError(validation.error ?? "Enter a valid domain.");
      return;
    }
    setValidationError(null);
    await onEvaluate(validation.domain);
  }

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className="space-y-2" noValidate>
        <Label htmlFor="evaluation-domain">Domain to evaluate</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id="evaluation-domain"
            value={domainInput}
            onChange={(event) => {
              setDomainInput(event.target.value);
              setValidationError(null);
            }}
            placeholder="e.g. youtube.com"
            aria-invalid={Boolean(validationError)}
            disabled={isEvaluating}
            className="min-w-0 flex-1 font-mono text-xs"
          />
          <Button type="submit" size="sm" disabled={isEvaluating}>
            {isEvaluating ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Search />
            )}
            {isEvaluating ? "Evaluating..." : "Evaluate"}
          </Button>
        </div>
        {validationError ? (
          <p role="alert" className="text-[11px] text-danger-foreground">
            {validationError}
          </p>
        ) : null}
      </form>

      <ErrorAlert title="Evaluation unavailable" error={error} />

      {result ? (
        <div
          aria-label="Evaluation result"
          className="space-y-3 rounded-md border bg-background p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold text-foreground">
              {result.domain}
            </span>
            <Badge
              variant={
                result.decision === "restricted" ? "default" : "secondary"
              }
            >
              {EVALUATION_DECISION_LABELS[result.decision]}
            </Badge>
          </div>

          <p className="text-xs text-muted-foreground">{result.reason}</p>

          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
            <div>
              <dt className="text-muted-foreground">Matched Policy</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {result.matched_policy_name ?? "None"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Policy Status</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {result.policy_status
                  ? POLICY_STATUS_LABELS[result.policy_status]
                  : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Sync State</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {EXTENSION_SYNC_STATE_LABELS[result.sync_state]}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Evaluated At</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {formatPolicyTimestamp(result.evaluated_at)}
              </dd>
            </div>
            {result.override_expires_at ? (
              <div className="col-span-2">
                <dt className="text-muted-foreground">Override Expires</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {formatPolicyTimestamp(result.override_expires_at)}
                </dd>
              </div>
            ) : null}
          </dl>
        </div>
      ) : !error ? (
        <EmptyPanelState
          icon={<Search className="h-5 w-5" />}
          title="No evaluation run yet"
          description="Enter an exact domain to check whether it would be restricted, paused, overridden, or allowed under approved policies."
        />
      ) : null}
    </div>
  );
}
