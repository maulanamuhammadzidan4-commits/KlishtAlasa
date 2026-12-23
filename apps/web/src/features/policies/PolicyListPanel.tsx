import { Clock, Loader2, Plus, Shield, Sparkles } from "lucide-react";

import {
  EmptyPanelState,
  ErrorAlert,
  PaginationControls,
} from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  getPolicyDeliveryLabel,
  POLICY_CREATOR_LABELS,
  POLICY_RULE_TYPE_LABELS,
  POLICY_STATUS_LABELS,
} from "@/features/policies/labels";
import { cn } from "@/lib/utils";
import {
  POLICY_STATUSES,
  type PolicyRecord,
  type PolicyStatus,
} from "@/types/policies";

export interface PolicyListPanelProps {
  policies: PolicyRecord[];
  total: number;
  limit: number;
  offset: number;
  selectedPolicyId: string | null;
  statusFilter: PolicyStatus | "";
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: Error | null;
  onStatusFilterChange: (nextStatus: PolicyStatus | "") => void;
  onClearFilters: () => void;
  onOffsetChange: (nextOffset: number) => void;
  onSelectPolicy: (policy: PolicyRecord) => void;
  onCreateNew: () => void;
  onRetry: () => void;
}

export function PolicyListPanel({
  policies,
  total,
  limit,
  offset,
  selectedPolicyId,
  statusFilter,
  isLoading,
  isFetching,
  isError,
  error,
  onStatusFilterChange,
  onClearFilters,
  onOffsetChange,
  onSelectPolicy,
  onCreateNew,
  onRetry,
}: PolicyListPanelProps) {
  const hasFilters = Boolean(statusFilter);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="w-48 space-y-1">
          <Label htmlFor="policy-status-filter" className="text-[11px]">
            Status
          </Label>
          <Select
            id="policy-status-filter"
            value={statusFilter}
            onChange={(event) =>
              onStatusFilterChange(event.target.value as PolicyStatus | "")
            }
          >
            <option value="">All statuses</option>
            {POLICY_STATUSES.map((status) => (
              <option key={status} value={status}>
                {POLICY_STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
        </div>

        {hasFilters ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClearFilters}
          >
            Clear filter
          </Button>
        ) : null}
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading policies...</span>
        </div>
      ) : isError ? (
        <ErrorAlert
          title="Failed to load policies"
          error={error}
          onRetry={onRetry}
        />
      ) : policies.length === 0 ? (
        <div className="space-y-3">
          <EmptyPanelState
            icon={<Shield className="h-5 w-5" />}
            title={
              hasFilters
                ? "No policies match the selected status"
                : "No policies created yet"
            }
            description={
              hasFilters
                ? "Change or clear the status filter to see other policies."
                : "Create a draft policy to define blocked domains. Drafts are never enforced until explicitly approved."
            }
          />
          <div className="flex justify-center">
            <Button type="button" size="sm" onClick={onCreateNew}>
              <Plus />
              New Draft Policy
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {isFetching ? (
            <p className="text-[11px] text-muted-foreground">Refreshing...</p>
          ) : null}

          <ul className="space-y-2" aria-label="Policies">
            {policies.map((policy) => {
              const isSelected = policy.id === selectedPolicyId;
              const isActive = policy.status === "active";
              const overrideCount = policy.active_overrides.length;

              return (
                <li key={policy.id}>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelectPolicy(policy)}
                    className={cn(
                      "w-full rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isSelected
                        ? "border-primary bg-accent/50"
                        : "bg-background hover:bg-accent/30",
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-foreground">
                            {policy.name}
                          </span>
                          <Badge variant={isActive ? "default" : "outline"}>
                            {POLICY_STATUS_LABELS[policy.status]}
                          </Badge>
                          <Badge
                            variant="muted"
                            className="font-mono text-[10px]"
                          >
                            rev {policy.revision}
                          </Badge>
                          <Badge variant="secondary">
                            {POLICY_RULE_TYPE_LABELS[policy.rule_type]}
                          </Badge>
                          {overrideCount > 0 ? (
                            <Badge
                              variant="outline"
                              className="gap-1 border-warning-border bg-warning-surface text-warning-foreground"
                            >
                              <Clock className="h-3 w-3" />
                              {overrideCount}{" "}
                              {overrideCount === 1 ? "override" : "overrides"}
                            </Badge>
                          ) : null}
                          {policy.created_by === "ai" ? (
                            <Badge variant="outline" className="gap-1">
                              <Sparkles className="h-3 w-3" />
                              {POLICY_CREATOR_LABELS[policy.created_by]}
                            </Badge>
                          ) : null}
                        </div>

                        <p className="font-mono text-[11px] text-muted-foreground">
                          {policy.rule_config.domains.slice(0, 4).join(", ")}
                          {policy.rule_config.domains.length > 4
                            ? ` +${policy.rule_config.domains.length - 4} more`
                            : ""}
                        </p>
                      </div>

                      <span
                        className={cn(
                          "shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium",
                          isActive
                            ? "border-success-border bg-success-surface text-success-foreground"
                            : "border-border bg-muted text-muted-foreground",
                        )}
                      >
                        {getPolicyDeliveryLabel(policy)}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>

          <PaginationControls
            offset={offset}
            limit={limit}
            itemCount={policies.length}
            total={total}
            onOffsetChange={onOffsetChange}
          />
        </div>
      )}
    </div>
  );
}
