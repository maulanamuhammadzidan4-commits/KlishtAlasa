import { ShieldCheck } from "lucide-react";

import { WorkspacePanel } from "@/components/layout";
import type { PolicyRecord } from "@/features/policies/provisional-contract";

export interface PolicySummaryPanelProps {
  policies: PolicyRecord[];
  total: number;
  contractPending: boolean;
}

/**
 * Lightweight client-derived counts from the loaded policy list.
 * Backend v1 does not expose a dedicated summary endpoint.
 */
export function PolicySummaryPanel({
  policies,
  total,
  contractPending,
}: PolicySummaryPanelProps) {
  const activeCount = policies.filter((p) => p.status === "active").length;
  const draftCount = policies.filter((p) => p.status === "draft").length;
  const aiDraftCount = policies.filter(
    (p) => p.status === "draft" && p.created_by === "ai",
  ).length;
  const pausedCount = policies.filter((p) => p.status === "paused").length;

  return (
    <WorkspacePanel
      title="Policy Overview"
      subtitle={
        contractPending
          ? "No backend summary endpoint — awaiting final M5 integration"
          : `Counts from ${policies.length} loaded ${policies.length === 1 ? "policy" : "policies"} (${total} total)`
      }
      badge={contractPending ? "Pending" : "Loaded page"}
      icon={<ShieldCheck className="h-3.5 w-3.5" />}
    >
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-md border bg-background px-3 py-2">
          <div className="text-[11px] text-muted-foreground">Active</div>
          <div className="mt-1 text-lg font-semibold tabular-nums leading-none">
            {activeCount}
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            Offered to extension
          </div>
        </div>

        <div className="rounded-md border bg-background px-3 py-2">
          <div className="text-[11px] text-muted-foreground">Draft</div>
          <div className="mt-1 text-lg font-semibold tabular-nums leading-none">
            {draftCount}
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            {aiDraftCount > 0 ? `${aiDraftCount} AI-suggested` : "Not enforced"}
          </div>
        </div>

        <div className="rounded-md border bg-background px-3 py-2">
          <div className="text-[11px] text-muted-foreground">Paused</div>
          <div className="mt-1 text-lg font-semibold tabular-nums leading-none">
            {pausedCount}
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            Switched off by user
          </div>
        </div>

        <div className="rounded-md border bg-background px-3 py-2">
          <div className="text-[11px] text-muted-foreground">Total</div>
          <div className="mt-1 text-lg font-semibold tabular-nums leading-none">
            {total}
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            Matching filter
          </div>
        </div>
      </div>
    </WorkspacePanel>
  );
}
