import { ShieldCheck } from "lucide-react";

import { WorkspacePanel } from "@/components/layout";
import type { PolicyRecord } from "@/types/policies";

export interface PolicySummaryPanelProps {
  policies: PolicyRecord[];
  total: number;
  isLoading: boolean;
}

/**
 * Lightweight client-derived counts from the loaded policy list.
 * Backend v1 does not expose a dedicated summary endpoint.
 */
export function PolicySummaryPanel({
  policies,
  total,
  isLoading,
}: PolicySummaryPanelProps) {
  const activeCount = policies.filter((p) => p.status === "active").length;
  const draftCount = policies.filter((p) => p.status === "draft").length;
  const aiDraftCount = policies.filter(
    (p) => p.status === "draft" && p.created_by === "ai",
  ).length;
  const pausedCount = policies.filter((p) => p.status === "paused").length;
  const liveOverridesCount = policies.reduce(
    (sum, p) => sum + p.active_overrides.length,
    0,
  );

  return (
    <WorkspacePanel
      title="Policy Overview"
      subtitle={
        isLoading
          ? "Loading policy counts..."
          : `Counts from ${policies.length} loaded ${policies.length === 1 ? "policy" : "policies"} (${total} total)`
      }
      badge="Loaded page"
      icon={<ShieldCheck className="h-3.5 w-3.5" />}
    >
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-md border bg-background px-3 py-2">
          <div className="text-[11px] text-muted-foreground">Active</div>
          <div className="mt-1 text-lg font-semibold tabular-nums leading-none">
            {isLoading ? "—" : activeCount}
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            Offered to extension
          </div>
        </div>

        <div className="rounded-md border bg-background px-3 py-2">
          <div className="text-[11px] text-muted-foreground">Draft</div>
          <div className="mt-1 text-lg font-semibold tabular-nums leading-none">
            {isLoading ? "—" : draftCount}
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            {aiDraftCount > 0 ? `${aiDraftCount} AI-suggested` : "Not enforced"}
          </div>
        </div>

        <div className="rounded-md border bg-background px-3 py-2">
          <div className="text-[11px] text-muted-foreground">Paused</div>
          <div className="mt-1 text-lg font-semibold tabular-nums leading-none">
            {isLoading ? "—" : pausedCount}
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            Switched off by user
          </div>
        </div>

        <div className="rounded-md border bg-background px-3 py-2">
          <div className="text-[11px] text-muted-foreground">
            Active Overrides
          </div>
          <div className="mt-1 text-lg font-semibold tabular-nums leading-none">
            {isLoading ? "—" : liveOverridesCount}
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            Per-domain exceptions
          </div>
        </div>

        <div className="col-span-2 rounded-md border bg-background px-3 py-2 sm:col-span-1">
          <div className="text-[11px] text-muted-foreground">Total</div>
          <div className="mt-1 text-lg font-semibold tabular-nums leading-none">
            {isLoading ? "—" : total}
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            Matching filter
          </div>
        </div>
      </div>
    </WorkspacePanel>
  );
}
