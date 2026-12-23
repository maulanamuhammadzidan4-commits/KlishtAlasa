import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";

import { ErrorAlert } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { usePolicyQuery } from "@/features/policies/queries";
import {
  findOverlappingActivePolicies,
  getNextOverrideExpiryMs,
  MAX_OVERRIDE_REASON_LENGTH,
  validateOverrideForm,
  type OverrideFormErrors,
  type PolicyDomainOverlap,
} from "@/features/policies/validation";
import { ApiClientError } from "@/lib/api-client";
import {
  OVERRIDE_DURATION_OPTIONS,
  type CreatePolicyOverrideInput,
  type PolicyOverride,
  type PolicyRecord,
} from "@/types/policies";

export interface PolicyDetailPanelProps {
  policyId: string;
  activePolicies: PolicyRecord[];
  activePoliciesTotal: number;
  activePoliciesError: Error | null;
  isBusy: boolean;
  actionError: Error | null;
  successMessage: string | null;
  onEdit: (policy: PolicyRecord) => void;
  onApprove: (policy: PolicyRecord) => Promise<boolean>;
  onPause: (policy: PolicyRecord) => Promise<boolean>;
  onResume: (policy: PolicyRecord) => Promise<boolean>;
  onCreateOverride: (
    policy: PolicyRecord,
    payload: CreatePolicyOverrideInput,
  ) => Promise<boolean>;
  onEndOverride: (
    policy: PolicyRecord,
    override: PolicyOverride,
  ) => Promise<boolean>;
  onOverrideExpired: (policyId: string) => void;
  onClearError: () => void;
}

type ActiveDialog = "none" | "approve" | "pause" | "override";

function OverlapWarningList({
  domain,
  overlaps,
  incompleteOverlapCheck,
}: {
  domain: string;
  overlaps: PolicyDomainOverlap[];
  incompleteOverlapCheck: boolean;
}) {
  if (overlaps.length === 0 && !incompleteOverlapCheck) {
    return null;
  }

  return (
    <div
      role="alert"
      className="space-y-1.5 rounded-md border border-warning-border bg-warning-surface px-2.5 py-2 text-[11px] text-warning-foreground"
    >
      {overlaps.map((overlap) => (
        <div
          key={`${overlap.policy.id}-${overlap.kind}`}
          className="flex items-start gap-1.5"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {overlap.kind === "blocking" ? (
              <>
                <strong>{overlap.policy.name}</strong> also blocks{" "}
                <code className="font-mono">{domain}</code>. This override will
                not unblock <code className="font-mono">{domain}</code> unless
                you also add an override on{" "}
                <strong>{overlap.policy.name}</strong>.
              </>
            ) : overlap.kind === "overridden" ? (
              <>
                <strong>{overlap.policy.name}</strong>{" "}
                {overlap.subdomains ? (
                  <>
                    currently exempts{" "}
                    {(overlap.subdomains ?? []).map((sub, idx) => (
                      <span key={sub}>
                        {idx > 0 ? ", " : ""}
                        <code className="font-mono">{sub}</code>
                      </span>
                    ))}
                  </>
                ) : (
                  <>
                    also covers{" "}
                    <code className="font-mono">{domain}</code>
                  </>
                )}{" "}
                (currently overridden until{" "}
                {formatPolicyTimestamp(
                  overlap.matchingOverrideExpiresAt ?? null,
                )}
                ). Blocking will resume there if that override expires first.
              </>
            ) : (
              <>
                <strong>{overlap.policy.name}</strong> still blocks{" "}
                {(overlap.subdomains ?? []).map((sub, idx) => (
                  <span key={sub}>
                    {idx > 0 ? ", " : ""}
                    <code className="font-mono">{sub}</code>
                  </span>
                ))}
                . An override on this policy will not unblock those subdomains.
              </>
            )}
          </span>
        </div>
      ))}
      {incompleteOverlapCheck ? (
        <div className="flex items-start gap-1.5">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Could not verify all active policies for domain overlap. Another
            active policy may still block{" "}
            <code className="font-mono">{domain}</code>.
          </span>
        </div>
      ) : null}
    </div>
  );
}

export function PolicyDetailPanel({
  policyId,
  activePolicies,
  activePoliciesTotal,
  activePoliciesError,
  isBusy,
  actionError,
  successMessage,
  onEdit,
  onApprove,
  onPause,
  onResume,
  onCreateOverride,
  onEndOverride,
  onOverrideExpired,
  onClearError,
}: PolicyDetailPanelProps) {
  const [dialog, setDialog] = useState<ActiveDialog>("none");
  const [overrideDomain, setOverrideDomain] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideDuration, setOverrideDuration] = useState("15");
  const [overrideErrors, setOverrideErrors] = useState<OverrideFormErrors>({});

  const { data, isLoading, isError, error, refetch } = usePolicyQuery(policyId);
  const policy = data?.data;

  // Automatically refetch policy data when the soonest active override expires.
  const activeOverrides = policy?.active_overrides;
  const lastExpiredKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!policy || !activeOverrides || activeOverrides.length === 0) {
      lastExpiredKeyRef.current = null;
      return;
    }

    const soonestMs = getNextOverrideExpiryMs(activeOverrides, Date.now());
    if (soonestMs === null) {
      return;
    }

    const expiryKey = `${policy.id}:${policy.revision}:${soonestMs}`;
    if (lastExpiredKeyRef.current === expiryKey) {
      return;
    }

    const delayMs = Math.max(0, soonestMs - Date.now() + 50);
    const timer = window.setTimeout(() => {
      lastExpiredKeyRef.current = expiryKey;
      onOverrideExpired(policy.id);
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [activeOverrides, onOverrideExpired, policy]);

  const incompleteOverlapCheck =
    Boolean(activePoliciesError) ||
    activePoliciesTotal > activePolicies.length;

  const formOverlaps = useMemo(() => {
    if (!policy || !overrideDomain.trim()) {
      return [];
    }
    return findOverlappingActivePolicies(
      policy.id,
      overrideDomain,
      activePolicies,
    );
  }, [activePolicies, overrideDomain, policy]);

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

  if (!policy) {
    return null;
  }

  const isActive = policy.status === "active";
  const isConflict =
    actionError instanceof ApiClientError && actionError.status === 409;
  const domainListId = `override-domain-options-${policy.id}`;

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

  async function handleConfirmPause() {
    if (!policy) {
      return;
    }
    const ok = await onPause(policy);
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
        domain: overrideDomain,
        reason: overrideReason,
        durationMinutes: overrideDuration,
      },
      policy.rule_config.domains,
      policy.revision,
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
      setOverrideDomain("");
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

      {policy.active_overrides.length > 0 ? (
        <section
          aria-label="Active overrides"
          className="space-y-2 rounded-md border border-warning-border bg-warning-surface px-3 py-2.5 text-xs text-warning-foreground"
        >
          <div className="flex items-center gap-1.5 font-medium">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>
              Active overrides ({policy.active_overrides.length})
            </span>
          </div>
          <p className="text-[11px]">
            Each override applies only to this policy and expires automatically.
          </p>
          <ul className="space-y-2">
            {policy.active_overrides.map((override) => {
              const overlaps = findOverlappingActivePolicies(
                policy.id,
                override.domain,
                activePolicies,
              );
              return (
                <li
                  key={override.id}
                  className="space-y-1.5 rounded border border-warning-border/70 bg-background/80 p-2 text-foreground"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-xs font-semibold">
                        {override.domain}
                      </span>
                      <span className="ml-1.5 text-[11px] text-muted-foreground">
                        {override.duration_minutes} min
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isBusy}
                      aria-label={`End override for ${override.domain}`}
                      onClick={() => void onEndOverride(policy, override)}
                    >
                      <XCircle />
                      End Early
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Reason: {override.reason}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Expires: {formatPolicyTimestamp(override.expires_at)}
                  </p>
                  <OverlapWarningList
                    domain={override.domain}
                    overlaps={overlaps}
                    incompleteOverlapCheck={incompleteOverlapCheck}
                  />
                </li>
              );
            })}
          </ul>
        </section>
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
          <p className="font-medium">Conflict (409)</p>
          <p className="text-[11px]">
            {actionError.message ||
              `This policy changed since revision ${policy.revision}. Reload to view the current state before trying again.`}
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
      ) : dialog === "pause" ? (
        <div
          role="alertdialog"
          aria-label="Confirm pausing policy"
          className="space-y-2 rounded-md border border-warning-border bg-warning-surface p-2.5 text-warning-foreground"
        >
          <p className="text-xs font-medium">
            Pause this policy and end active overrides?
          </p>
          <p className="text-[11px]">
            Pausing stops offering this policy to the extension and ends{" "}
            {policy.active_overrides.length} active{" "}
            {policy.active_overrides.length === 1 ? "override" : "overrides"}.
            Resuming later will not revive them.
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
              onClick={() => void handleConfirmPause()}
            >
              <Pause />
              {isBusy ? "Pausing..." : "Confirm Pause"}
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
          <p className="text-xs font-medium text-foreground">
            Temporary Domain Override
          </p>

          <p className="text-[11px] text-muted-foreground">
            Overrides one domain (or a subdomain) within{" "}
            <strong>this policy only</strong>, expires automatically, and does
            not affect other policies.
          </p>

          <div className="space-y-1.5">
            <Label htmlFor="override-domain" className="text-[11px]">
              Domain or covered subdomain
            </Label>
            <Input
              id="override-domain"
              list={domainListId}
              value={overrideDomain}
              onChange={(event) => {
                setOverrideDomain(event.target.value);
                setOverrideErrors((prev) => ({ ...prev, domain: undefined }));
              }}
              placeholder={policy.rule_config.domains[0] ?? "youtube.com"}
              aria-invalid={Boolean(overrideErrors.domain)}
              disabled={isBusy}
              className="font-mono text-xs"
            />
            <datalist id={domainListId}>
              {policy.rule_config.domains.map((domain) => (
                <option key={domain} value={domain} />
              ))}
            </datalist>
            <div className="flex flex-wrap gap-1">
              {policy.rule_config.domains.slice(0, 6).map((domain) => (
                <Button
                  key={domain}
                  type="button"
                  variant={overrideDomain === domain ? "default" : "outline"}
                  size="sm"
                  className="h-6 px-2 font-mono text-[10px]"
                  disabled={isBusy}
                  onClick={() => {
                    setOverrideDomain(domain);
                    setOverrideErrors((prev) => ({
                      ...prev,
                      domain: undefined,
                    }));
                  }}
                >
                  {domain}
                </Button>
              ))}
            </div>
            {overrideErrors.domain ? (
              <p className="text-[11px] text-danger-foreground">
                {overrideErrors.domain}
              </p>
            ) : null}
          </div>

          <OverlapWarningList
            domain={overrideDomain.trim().toLowerCase()}
            overlaps={formOverlaps}
            incompleteOverlapCheck={
              Boolean(overrideDomain.trim()) && incompleteOverlapCheck
            }
          />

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
              placeholder="e.g. Lecture video"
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
              {isBusy ? "Creating..." : "Create Override"}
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
                  onClick={() => {
                    if (policy.active_overrides.length > 0) {
                      setDialog("pause");
                    } else {
                      void onPause(policy);
                    }
                  }}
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
                    onClearError();
                    setOverrideErrors({});
                    setOverrideDomain(policy.rule_config.domains[0] ?? "");
                    setDialog("override");
                  }}
                >
                  <Clock />
                  Add Override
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
