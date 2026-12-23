import { Loader2, Shield, ShieldCheck } from "lucide-react";

import { ErrorAlert, WorkspacePanel } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { EXTENSION_SYNC_STATE_LABELS, formatPolicyTimestamp } from "@/features/policies/labels";
import type { PolicySummary } from "@/features/policies/provisional-contract";

export interface PolicySummaryPanelProps {
  summary: PolicySummary | undefined;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  onRetry: () => void;
}

export function PolicySummaryPanel({
  summary,
  isLoading,
  isError,
  error,
  onRetry,
}: PolicySummaryPanelProps) {
  return (
    <WorkspacePanel
      title="Policy Summary"
      subtitle="Approval counts and extension delivery status"
      badge={
        summary ? EXTENSION_SYNC_STATE_LABELS[summary.sync_state] : undefined
      }
      icon={<ShieldCheck className="h-3.5 w-3.5" />}
    >
      {isLoading ? (
        <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading policy summary...</span>
        </div>
      ) : isError ? (
        <ErrorAlert
          title="Failed to load policy summary"
          error={error}
          onRetry={onRetry}
        />
      ) : summary ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-md border bg-background px-3 py-2">
            <div className="text-[11px] text-muted-foreground">
              Approved &amp; Active
            </div>
            <div className="mt-1 text-lg font-semibold tabular-nums leading-none">
              {summary.approved_active_count}
            </div>
            <div className="mt-1 text-[10px] text-muted-foreground">
              {summary.sync_state === "contract_pending"
                ? "Inactive until API connected"
                : "Eligible for extension"}
            </div>
          </div>

          <div className="rounded-md border bg-background px-3 py-2">
            <div className="text-[11px] text-muted-foreground">
              Drafts (Pending)
            </div>
            <div className="mt-1 text-lg font-semibold tabular-nums leading-none">
              {summary.draft_count}
            </div>
            <div className="mt-1 text-[10px] text-muted-foreground">
              {summary.ai_suggested_draft_count > 0
                ? `${summary.ai_suggested_draft_count} AI-suggested`
                : "Never enforced"}
            </div>
          </div>

          <div className="rounded-md border bg-background px-3 py-2">
            <div className="text-[11px] text-muted-foreground">Paused</div>
            <div className="mt-1 text-lg font-semibold tabular-nums leading-none">
              {summary.paused_count}
            </div>
            <div className="mt-1 text-[10px] text-muted-foreground">
              Temporarily suspended
            </div>
          </div>

          <div className="rounded-md border bg-background px-3 py-2">
            <div className="text-[11px] text-muted-foreground">
              Active Overrides
            </div>
            <div className="mt-1 text-lg font-semibold tabular-nums leading-none">
              {summary.active_override_count}
            </div>
            <div className="mt-1 text-[10px] text-muted-foreground">
              User-allowed exceptions
            </div>
          </div>

          <div className="col-span-2 rounded-md border bg-background px-3 py-2 sm:col-span-1">
            <div className="text-[11px] text-muted-foreground">
              Extension Sync
            </div>
            <div className="mt-1.5 flex items-center gap-1.5">
              <Badge
                variant={
                  summary.sync_state === "synced" ? "default" : "outline"
                }
              >
                {EXTENSION_SYNC_STATE_LABELS[summary.sync_state]}
              </Badge>
            </div>
            <div className="mt-1 text-[10px] text-muted-foreground">
              {summary.last_synced_at
                ? formatPolicyTimestamp(summary.last_synced_at)
                : "No sync recorded"}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
          <Shield className="h-4 w-4" />
          <span>No policy summary available.</span>
        </div>
      )}
    </WorkspacePanel>
  );
}
