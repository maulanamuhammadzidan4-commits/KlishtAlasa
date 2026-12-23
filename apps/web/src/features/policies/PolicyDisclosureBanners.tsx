import { AlertTriangle, Info, ShieldAlert, WifiOff } from "lucide-react";

import { EXTENSION_SYNC_STATE_LABELS, OUT_OF_SCOPE_GAMES, formatPolicyTimestamp } from "@/features/policies/labels";
import type { ExtensionSyncState } from "@/features/policies/provisional-contract";

export interface PolicySyncBannerProps {
  syncState: ExtensionSyncState;
  lastSyncedAt: string | null;
  note: string | null;
}

/**
 * Discloses backend contract availability and extension sync staleness so
 * enforcement is never falsely reported as current.
 */
export function PolicySyncBanner({
  syncState,
  lastSyncedAt,
  note,
}: PolicySyncBannerProps) {
  if (syncState === "synced") {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success-border bg-success-surface px-3.5 py-2 text-xs text-success-foreground"
      >
        <div className="flex items-center gap-2">
          <Info className="h-4 w-4 shrink-0" />
          <span>
            Extension sync: <strong>{EXTENSION_SYNC_STATE_LABELS[syncState]}</strong>
            {lastSyncedAt ? ` · Last synced ${formatPolicyTimestamp(lastSyncedAt)}` : ""}
          </span>
        </div>
        {note ? <span className="text-[11px]">{note}</span> : null}
      </div>
    );
  }

  const isDisconnected = syncState === "disconnected";
  const Icon = isDisconnected ? WifiOff : AlertTriangle;

  return (
    <div
      role="status"
      aria-label="Policy sync status"
      className={
        isDisconnected
          ? "flex flex-wrap items-start justify-between gap-2 rounded-lg border border-danger-border bg-danger-surface px-3.5 py-2.5 text-xs text-danger-foreground"
          : "flex flex-wrap items-start justify-between gap-2 rounded-lg border border-warning-border bg-warning-surface px-3.5 py-2.5 text-xs text-warning-foreground"
      }
    >
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="space-y-0.5">
          <p className="font-medium">
            {syncState === "contract_pending"
              ? "API contract pending — policy enforcement is inactive"
              : syncState === "stale"
                ? "Extension policy sync is stale"
                : "Extension disconnected — enforcement status unknown"}
          </p>
          <p className="text-[11px]">
            {note ??
              (syncState === "stale"
                ? "The browser extension has not confirmed the latest approved policies. Do not assume restrictions are currently enforced."
                : "Unable to confirm active policy delivery to the browser extension.")}
          </p>
        </div>
      </div>
      {lastSyncedAt ? (
        <span className="shrink-0 text-[11px]">
          Last sync: {formatPolicyTimestamp(lastSyncedAt)}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Permanent M5 disclosure covering browser-only scope, bypassability,
 * approval requirement, and out-of-scope games.
 */
export function BrowserLimitsDisclosure() {
  return (
    <section
      aria-label="Browser enforcement limits and disclosures"
      className="flex items-start gap-2.5 rounded-lg border bg-card px-3.5 py-2.5 text-[11px] text-muted-foreground shadow-xs"
    >
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
      <div className="space-y-1">
        <p className="font-medium text-foreground">
          Browser-only restrictions &amp; user authority
        </p>
        <p>
          Draft and AI-suggested policies are <strong>never</strong> enforced
          before explicit approval. Only approved, unpaused policies without an
          active override are eligible for distribution to the browser
          extension.
        </p>
        <p>
          Restrictions apply only to supported browser domains and can be
          bypassed by disabling the extension, using another browser, or opening
          native desktop apps. Out of scope for blocking:{" "}
          <span className="font-medium text-foreground">
            {OUT_OF_SCOPE_GAMES.join(", ")}
          </span>
          .
        </p>
      </div>
    </section>
  );
}
