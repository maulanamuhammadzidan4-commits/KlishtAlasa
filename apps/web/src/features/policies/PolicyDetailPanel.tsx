import { useState, type FormEvent } from "react";
import {
  CheckCircle2,
  Clock,
  Loader2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { ErrorAlert } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import {
  formatPolicyTimestamp,
  getPolicyDeliveryLabel,
  POLICY_CREATOR_LABELS,
  POLICY_RULE_TYPE_LABELS,
  POLICY_STATUS_LABELS,
} from "@/features/policies/labels";
import {
  OVERRIDE_DURATION_OPTIONS,
  type PolicyRecord,
  type ProvisionalCreateOverrideInput,
} from "@/features/policies/provisional-contract";
import { usePolicyQuery } from "@/features/policies/queries";
import {
  MAX_OVERRIDE_REASON_LENGTH,
  validateOverrideForm,
  type OverrideFormErrors,
} from "@/features/policies/validation";
import { ApiClientError } from "@/lib/api-client";

export interface PolicyDetailPanelProps {
  policyId: string;
  isBusy: boolean;
  actionError: Error | null;
  successMessage: string | null;
  onEdit: (policy: PolicyRecord) => void;
  onApprove: (policy: PolicyRecord) => Promise<boolean>;
  onPause: (policy: PolicyRecord) => Promise<boolean>;
  onResume: (policy: PolicyRecord) => Promise<boolean>;
  onCreateOverride: (
    policy: PolicyRecord,
    payload: ProvisionalCreateOverrideInput,
  ) => Promise<boolean>;
  onClearError: () => void;
}

type ActiveDialog = "none" | "approve" | "override";

export function PolicyDetailPanel({
  policyId,
  isBusy,
  actionError,
  successMessage,
  onEdit,
  onApprove,
  onPause,
  onResume,
  onCreateOverride,
  onClearError,
}: PolicyDetailPanelProps) {
  const [dialog, setDialog] = useState<ActiveDialog>("none");
  const [overrideDomain, setOverrideDomain] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideDuration, setOverrideDuration] = useState("15");
  const [overrideErrors, setOverrideErrors] = useState<OverrideFormErrors>({});

  const { data, isLoading, isError, error, refetch } = usePolicyQuery(policyId);

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading policy details...</span>
      </div>
    );
  }

  if (isError) {
    return (
      <ErrorAlert
        title="Failed to load policy details"
        error={error}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  const policy = data?.data;
  if (!policy) {
    return null;
  }

  const isActive = policy.status === "active";
  const isConflict =
    actionError instanceof ApiClientError && actionError.status === 409;
  const effectiveOverrideDomain =
    overrideDomain && policy.rule_config.domains.includes(overrideDomain)
      ? overrideDomain
      : (policy.rule_config.domains[0] ?? "");

  async function handleReload() {
    onClearError();
    setDialog("none");
    await refetch();
  }

  async function handleConfirmApprove() {
    if (!policy) {
      return;
    }
    const ok = await onApprove(policy);
    if (ok) {
      setDialog("none");
    }
  }

  async function handleSubmitOverride(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!policy) {
      return;
    }

    const validation = validateOverrideForm(
      {
        domain: effectiveOverrideDomain,
        reason: overrideReason,
        durationMinutes: overrideDuration,
      },
      policy.rule_config.domains,
    );
    if (Object.keys(validation.errors).length > 0) {
      setOverrideErrors(validation.errors);
      return;
    }

    setOverrideErrors({});
    if (!validation.payload) {
      return;
    }
    const ok = await onCreateOverride(policy, validation.payload);
    if (ok) {
      setOverrideReason("");
      setOverrideDuration("15");
      setDialog("none");
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={isActive ? "default" : "outline"}>
            {POLICY_STATUS_LABELS[policy.status]}
          </Badge>
          <Badge variant="muted" className="font-mono text-[10px]">
            rev {policy.revision}
          </Badge>
          <Badge variant="secondary">
            {POLICY_RULE_TYPE_LABELS[policy.rule_type]}
          </Badge>
          <Badge variant="outline" className="gap-1">
            {policy.created_by === "ai" ? (
              <Sparkles className="h-3 w-3" />
            ) : null}
            {POLICY_CREATOR_LABELS[policy.created_by]}
          </Badge>
        </div>

        <h2 className="text-sm font-semibold leading-snug text-foreground">
          {policy.name}
        </h2>

        <p className="text-[11px] font-medium text-muted-foreground">
          Delivery state:{" "}
          <span className="text-foreground">
            {getPolicyDeliveryLabel(policy)}
          </span>
        </p>

        <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
          {policy.description ?? "No description provided."}
        </p>
      </div>

      {policy.status === "draft" ? (
        <div
          role="note"
          className="rounded-md border border-warning-border bg-warning-surface px-3 py-2 text-[11px] text-warning-foreground"
        >
          {policy.created_by === "ai"
            ? "This policy was created by the AI Supervisor. It is a draft (not enforced) and requires explicit user approval before it is offered to the extension."
            : "This policy is a draft (not enforced) and is not offered to the browser extension until approved."}
        </div>
      ) : null}

      {policy.provisional_overrides && policy.provisional_overrides.length > 0 ? (
        <div
          role="status"
          className="space-y-1.5 rounded-md border border-warning-border bg-warning-surface px-3 py-2.5 text-xs text-warning-foreground"
        >
          <div className="flex items-center gap-1.5 font-medium">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>Active domain overrides (provisional)</span>
          </div>
          <ul className="space-y-1 text-[11px]">
            {policy.provisional_overrides.map((item) => (
              <li key={`${item.domain}-${item.expires_at}`}>
                <span className="font-mono font-medium">{item.domain}</span> (
                {item.duration_minutes} min, expires{" "}
                {formatPolicyTimestamp(item.expires_at)}) — {item.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Separator />

      <div className="space-y-1.5">
        <h3 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          Blocked Domains ({policy.rule_config.domains.length})
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {policy.rule_config.domains.map((domain) => (
            <Badge
              key={domain}
              variant="outline"
              className="font-mono text-[11px]"
            >
              {domain}
            </Badge>
          ))}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs">
        <div>
          <dt className="text-[11px] text-muted-foreground">Revision</dt>
          <dd className="mt-0.5 font-mono font-medium">{policy.revision}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Rule Version</dt>
          <dd className="mt-0.5 font-mono font-medium">
            v{policy.rule_config_version}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Approved At</dt>
          <dd className="mt-0.5 font-medium">
            {policy.approved_at
              ? formatPolicyTimestamp(policy.approved_at)
              : "Not approved"}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Updated At</dt>
          <dd className="mt-0.5 font-medium">
            {formatPolicyTimestamp(policy.updated_at)}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[11px] text-muted-foreground">Policy ID</dt>
          <dd className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
            {policy.id}
          </dd>
        </div>
      </dl>

      {isConflict ? (
        <div
          role="alert"
          className="space-y-2 rounded-md border border-warning-border bg-warning-surface px-3 py-2 text-xs text-warning-foreground"
        >
          <p className="font-medium">Revision conflict (409)</p>
          <p className="text-[11px]">
            This policy changed since revision {policy.revision}. Reload to view
            the current rule before trying again.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isBusy}
            onClick={() => void handleReload()}
          >
            <RefreshCw />
            Reload Latest Policy
          </Button>
        </div>
      ) : (
        <ErrorAlert error={actionError} className="px-3 py-2" />
      )}

      {successMessage ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border border-success-border bg-success-surface px-3 py-2 text-xs text-success-foreground"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMessage}</span>
        </div>
      ) : null}

      <Separator />

      {dialog === "approve" ? (
        <div
          role="alertdialog"
          aria-label="Confirm policy approval"
          className="space-y-2 rounded-md border border-warning-border bg-warning-surface p-2.5 text-warning-foreground"
        >
          <p className="text-xs font-medium">
            Approve and offer this policy to the extension?
          </p>
          <p className="text-[11px]">
            Approving revision {policy.revision} makes{" "}
            {policy.rule_config.domains.length}{" "}
            {policy.rule_config.domains.length === 1 ? "domain" : "domains"}{" "}
            active and offered to the browser extension. Editing the rule later
            will return it to draft until re-approved.
          </p>
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => setDialog("none")}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isBusy}
              onClick={() => void handleConfirmApprove()}
            >
              <ShieldCheck />
              {isBusy ? "Approving..." : "Confirm Approval"}
            </Button>
          </div>
        </div>
      ) : dialog === "override" ? (
        <form
          onSubmit={handleSubmitOverride}
          aria-label="Temporary domain override"
          className="space-y-2.5 rounded-md border bg-muted/20 p-2.5"
          noValidate
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-foreground">
              Temporary Domain Override
            </p>
            <Badge variant="outline">Schema pending</Badge>
          </div>

          <p className="text-[11px] text-muted-foreground">
            Scoped to one domain within this policy only, expires automatically,
            and does not affect other policies. Final backend endpoint and
            schema are pending confirmation.
          </p>

          <div className="space-y-1">
            <Label htmlFor="override-domain" className="text-[11px]">
              Domain in this policy
            </Label>
            <Select
              id="override-domain"
              value={effectiveOverrideDomain}
              onChange={(event) => {
                setOverrideDomain(event.target.value);
                setOverrideErrors((prev) => ({ ...prev, domain: undefined }));
              }}
              aria-invalid={Boolean(overrideErrors.domain)}
              disabled={isBusy}
            >
              {policy.rule_config.domains.map((domain) => (
                <option key={domain} value={domain}>
                  {domain}
                </option>
              ))}
            </Select>
            {overrideErrors.domain ? (
              <p className="text-[11px] text-danger-foreground">
                {overrideErrors.domain}
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="override-reason" className="text-[11px]">
                Reason (required)
              </Label>
              <span className="text-[10px] text-muted-foreground">
                {overrideReason.trim().length}/{MAX_OVERRIDE_REASON_LENGTH}
              </span>
            </div>
            <Textarea
              id="override-reason"
              value={overrideReason}
              onChange={(event) => {
                setOverrideReason(event.target.value);
                setOverrideErrors((prev) => ({ ...prev, reason: undefined }));
              }}
              placeholder="e.g. Checking MEXT tutorial video"
              aria-invalid={Boolean(overrideErrors.reason)}
              disabled={isBusy}
              rows={2}
            />
            {overrideErrors.reason ? (
              <p className="text-[11px] text-danger-foreground">
                {overrideErrors.reason}
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <Label htmlFor="override-duration" className="text-[11px]">
              Duration (auto-expires)
            </Label>
            <Select
              id="override-duration"
              value={overrideDuration}
              onChange={(event) => {
                setOverrideDuration(event.target.value);
                setOverrideErrors((prev) => ({
                  ...prev,
                  durationMinutes: undefined,
                }));
              }}
              aria-invalid={Boolean(overrideErrors.durationMinutes)}
              disabled={isBusy}
            >
              {OVERRIDE_DURATION_OPTIONS.map((minutes) => (
                <option key={minutes} value={String(minutes)}>
                  {minutes} minutes
                </option>
              ))}
            </Select>
            {overrideErrors.durationMinutes ? (
              <p className="text-[11px] text-danger-foreground">
                {overrideErrors.durationMinutes}
              </p>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => {
                setOverrideErrors({});
                setDialog("none");
              }}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isBusy}>
              {isBusy ? "Applying..." : "Request Override"}
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => onEdit(policy)}
            >
              <Pencil />
              Edit
            </Button>

            {policy.status === "draft" ? (
              <Button
                type="button"
                size="sm"
                disabled={isBusy}
                onClick={() => setDialog("approve")}
              >
                <ShieldCheck />
                Approve &amp; Activate
              </Button>
            ) : null}

            {policy.status === "active" ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => void onPause(policy)}
                >
                  <Pause />
                  Pause
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => {
                    setOverrideDomain(policy.rule_config.domains[0] ?? "");
                    setDialog("override");
                  }}
                >
                  <Clock />
                  Override (pending)
                </Button>
              </>
            ) : null}

            {policy.status === "paused" ? (
              <Button
                type="button"
                size="sm"
                disabled={isBusy}
                onClick={() => void onResume(policy)}
              >
                <Play />
                Resume
              </Button>
            ) : null}
          </div>
          <p className="text-right text-[10px] text-muted-foreground">
            Archive and delete are not part of the M5 v1 backend contract.
          </p>
        </div>
      )}
    </div>
  );
}
