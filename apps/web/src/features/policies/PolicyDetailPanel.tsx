import { useState, type FormEvent } from "react";
import {
  Archive,
  CheckCircle2,
  Clock,
  Loader2,
  Pause,
  Pencil,
  Play,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";

import { ErrorAlert } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import {
  formatPolicyTimestamp,
  getPolicyEnforcementLabel,
  isPolicyEnforced,
  POLICY_CATEGORY_LABELS,
  POLICY_ORIGIN_LABELS,
  POLICY_STATUS_LABELS,
} from "@/features/policies/labels";
import type {
  CreatePolicyOverrideInput,
  PolicyRecord,
} from "@/features/policies/provisional-contract";
import { usePolicyQuery } from "@/features/policies/queries";
import {
  MAX_OVERRIDE_DURATION_MINUTES,
  MAX_OVERRIDE_REASON_LENGTH,
  MIN_OVERRIDE_DURATION_MINUTES,
  validateOverrideForm,
  type OverrideFormErrors,
} from "@/features/policies/validation";

export interface PolicyDetailPanelProps {
  policyId: string;
  isBusy: boolean;
  actionError: Error | null;
  successMessage: string | null;
  onEdit: (policy: PolicyRecord) => void;
  onApprove: (policyId: string) => Promise<boolean>;
  onPause: (policyId: string) => Promise<boolean>;
  onResume: (policyId: string) => Promise<boolean>;
  onCreateOverride: (
    policyId: string,
    payload: CreatePolicyOverrideInput,
  ) => Promise<boolean>;
  onEndOverride: (policyId: string) => Promise<boolean>;
  onArchive: (policyId: string) => Promise<boolean>;
}

type ActiveDialog = "none" | "approve" | "override" | "archive";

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
  onEndOverride,
  onArchive,
}: PolicyDetailPanelProps) {
  const [dialog, setDialog] = useState<ActiveDialog>("none");
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideDuration, setOverrideDuration] = useState("30");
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

  const enforced = isPolicyEnforced(policy);

  async function handleConfirmApprove() {
    if (!policy) {
      return;
    }
    const ok = await onApprove(policy.id);
    if (ok) {
      setDialog("none");
    }
  }

  async function handleConfirmArchive() {
    if (!policy) {
      return;
    }
    const ok = await onArchive(policy.id);
    if (ok) {
      setDialog("none");
    }
  }

  async function handleSubmitOverride(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!policy) {
      return;
    }

    const validation = validateOverrideForm({
      reason: overrideReason,
      durationMinutes: overrideDuration,
    });
    if (Object.keys(validation.errors).length > 0) {
      setOverrideErrors(validation.errors);
      return;
    }

    setOverrideErrors({});
    if (!validation.payload) {
      return;
    }
    const ok = await onCreateOverride(policy.id, validation.payload);
    if (ok) {
      setOverrideReason("");
      setOverrideDuration("30");
      setDialog("none");
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={enforced ? "default" : "outline"}>
            {POLICY_STATUS_LABELS[policy.status]}
          </Badge>
          <Badge variant="secondary">
            {POLICY_CATEGORY_LABELS[policy.category]}
          </Badge>
          <Badge variant="outline" className="gap-1">
            {policy.origin === "ai_suggested" ? (
              <Sparkles className="h-3 w-3" />
            ) : null}
            {POLICY_ORIGIN_LABELS[policy.origin]}
          </Badge>
        </div>

        <h2 className="text-sm font-semibold leading-snug text-foreground">
          {policy.name}
        </h2>

        <p className="text-[11px] font-medium text-muted-foreground">
          Enforcement state:{" "}
          <span className="text-foreground">
            {getPolicyEnforcementLabel(policy)}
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
          {policy.origin === "ai_suggested"
            ? "This policy was suggested by the AI Supervisor. It is a draft and is never enforced unless you explicitly approve it."
            : "This policy is a draft and is never enforced or distributed to the browser extension until approved."}
        </div>
      ) : null}

      {policy.active_override ? (
        <div
          role="status"
          className="space-y-1.5 rounded-md border border-warning-border bg-warning-surface px-3 py-2.5 text-xs text-warning-foreground"
        >
          <div className="flex items-center gap-1.5 font-medium">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>Temporary override active</span>
          </div>
          <p className="text-[11px]">Reason: {policy.active_override.reason}</p>
          <p className="text-[11px]">
            Expires: {formatPolicyTimestamp(policy.active_override.expires_at)}
          </p>
          <div className="pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => void onEndOverride(policy.id)}
            >
              <XCircle />
              End Override
            </Button>
          </div>
        </div>
      ) : null}

      <Separator />

      <div className="space-y-1.5">
        <h3 className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          Domains ({policy.domains.length})
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {policy.domains.map((domain) => (
            <Badge key={domain} variant="outline" className="font-mono text-[11px]">
              {domain}
            </Badge>
          ))}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs">
        <div>
          <dt className="text-[11px] text-muted-foreground">Approved At</dt>
          <dd className="mt-0.5 font-medium">
            {policy.approved_at
              ? formatPolicyTimestamp(policy.approved_at)
              : "Not approved"}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Paused At</dt>
          <dd className="mt-0.5 font-medium">
            {policy.paused_at ? formatPolicyTimestamp(policy.paused_at) : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Created</dt>
          <dd className="mt-0.5 font-medium">
            {formatPolicyTimestamp(policy.created_at)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Updated</dt>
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

      <ErrorAlert error={actionError} className="px-3 py-2" />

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
          <p className="text-xs font-medium">Approve and activate this policy?</p>
          <p className="text-[11px]">
            Once approved, {policy.domains.length}{" "}
            {policy.domains.length === 1 ? "domain" : "domains"} become eligible
            for browser extension restriction. You can pause or override it at
            any time.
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
          aria-label="Create temporary override"
          className="space-y-2.5 rounded-md border bg-muted/20 p-2.5"
          noValidate
        >
          <p className="text-xs font-medium text-foreground">
            Create Temporary Override
          </p>
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="override-reason" className="text-[11px]">
                Reason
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
              placeholder="e.g. Checking MEXT tutorial video on YouTube"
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
              Duration (minutes, {MIN_OVERRIDE_DURATION_MINUTES}–
              {MAX_OVERRIDE_DURATION_MINUTES})
            </Label>
            <Input
              id="override-duration"
              type="number"
              min={MIN_OVERRIDE_DURATION_MINUTES}
              max={MAX_OVERRIDE_DURATION_MINUTES}
              step={1}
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
            />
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
              {isBusy ? "Applying..." : "Apply Override"}
            </Button>
          </div>
        </form>
      ) : dialog === "archive" ? (
        <div
          role="alertdialog"
          aria-label="Confirm policy archival"
          className="space-y-2 rounded-md border border-danger-border bg-danger-surface p-2.5 text-danger-foreground"
        >
          <p className="text-xs font-medium">Archive this policy?</p>
          <p className="text-[11px]">
            Archived policies are removed from extension distribution and remain
            read-only for audit history.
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
              variant="destructive"
              size="sm"
              disabled={isBusy}
              onClick={() => void handleConfirmArchive()}
            >
              {isBusy ? "Archiving..." : "Confirm Archive"}
            </Button>
          </div>
        </div>
      ) : policy.status === "archived" ? (
        <p className="text-[11px] text-muted-foreground">
          This policy is archived and cannot be enforced or edited.
        </p>
      ) : (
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

          {policy.status === "approved" ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={() => void onPause(policy.id)}
              >
                <Pause />
                Pause
              </Button>
              {!policy.active_override ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => setDialog("override")}
                >
                  <Clock />
                  Override
                </Button>
              ) : null}
            </>
          ) : null}

          {policy.status === "paused" ? (
            <Button
              type="button"
              size="sm"
              disabled={isBusy}
              onClick={() => void onResume(policy.id)}
            >
              <Play />
              Resume
            </Button>
          ) : null}

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isBusy}
            onClick={() => setDialog("archive")}
          >
            <Archive />
            Archive
          </Button>
        </div>
      )}
    </div>
  );
}
