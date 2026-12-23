import { History, Loader2 } from "lucide-react";

import {
  EmptyPanelState,
  ErrorAlert,
  PaginationControls,
} from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  AUDIT_OUTCOME_LABELS,
  formatPolicyTimestamp,
} from "@/features/policies/labels";
import {
  AUDIT_OUTCOMES,
  type AuditOutcome,
  type PolicyAuditEvent,
} from "@/features/policies/provisional-contract";

export interface PolicyAuditPanelProps {
  events: PolicyAuditEvent[];
  total: number;
  limit: number;
  offset: number;
  actionFilter: string;
  outcomeFilter: AuditOutcome | "";
  contractPending: boolean;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  onActionFilterChange: (nextAction: string) => void;
  onOutcomeFilterChange: (nextOutcome: AuditOutcome | "") => void;
  onOffsetChange: (nextOffset: number) => void;
  onRetry: () => void;
}

export function PolicyAuditPanel({
  events,
  total,
  limit,
  offset,
  actionFilter,
  outcomeFilter,
  contractPending,
  isLoading,
  isError,
  error,
  onActionFilterChange,
  onOutcomeFilterChange,
  onOffsetChange,
  onRetry,
}: PolicyAuditPanelProps) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="audit-action-filter" className="text-[11px]">
            Filter by action
          </Label>
          <Input
            id="audit-action-filter"
            value={actionFilter}
            onChange={(event) => onActionFilterChange(event.target.value)}
            placeholder="e.g. policy.approved"
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="audit-outcome-filter" className="text-[11px]">
            Outcome
          </Label>
          <Select
            id="audit-outcome-filter"
            value={outcomeFilter}
            onChange={(event) =>
              onOutcomeFilterChange(event.target.value as AuditOutcome | "")
            }
          >
            <option value="">All outcomes</option>
            {AUDIT_OUTCOMES.map((outcome) => (
              <option key={outcome} value={outcome}>
                {AUDIT_OUTCOME_LABELS[outcome]}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading audit events...</span>
        </div>
      ) : isError ? (
        <ErrorAlert
          title="Failed to load audit events"
          error={error}
          onRetry={onRetry}
        />
      ) : events.length === 0 ? (
        <EmptyPanelState
          icon={<History className="h-5 w-5" />}
          title={
            contractPending
              ? "No audit events loaded (API contract pending)"
              : "No audit events recorded"
          }
          description={
            contractPending
              ? "Policy approval, pause, resume, and override audit events will appear here once the M5 backend contract is connected."
              : "No policy audit events match the current filters."
          }
        />
      ) : (
        <div className="space-y-2">
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
                <tr>
                  <th className="px-2.5 py-2 font-medium">Occurred</th>
                  <th className="px-2.5 py-2 font-medium">Action</th>
                  <th className="px-2.5 py-2 font-medium">Actor</th>
                  <th className="px-2.5 py-2 font-medium">Resource</th>
                  <th className="px-2.5 py-2 font-medium">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {events.map((event) => (
                  <tr key={event.id} className="bg-background">
                    <td className="whitespace-nowrap px-2.5 py-2 text-[11px] text-muted-foreground">
                      {formatPolicyTimestamp(event.occurred_at)}
                    </td>
                    <td className="px-2.5 py-2 font-mono text-[11px]">
                      {event.action}
                    </td>
                    <td className="px-2.5 py-2 text-[11px]">
                      {event.actor_type}
                      {event.actor_id ? ` (${event.actor_id.slice(0, 8)})` : ""}
                    </td>
                    <td className="px-2.5 py-2 font-mono text-[11px] text-muted-foreground">
                      {event.resource_type ?? "—"}
                      {event.resource_id
                        ? `:${event.resource_id.slice(0, 8)}`
                        : ""}
                    </td>
                    <td className="px-2.5 py-2">
                      <Badge
                        variant={
                          event.outcome === "denied" ||
                          event.outcome === "failed"
                            ? "outline"
                            : "secondary"
                        }
                      >
                        {AUDIT_OUTCOME_LABELS[event.outcome]}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <PaginationControls
            offset={offset}
            limit={limit}
            itemCount={events.length}
            total={total}
            onOffsetChange={onOffsetChange}
          />
        </div>
      )}
    </div>
  );
}
