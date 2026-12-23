import { Loader2, Plus, Shield, Sparkles } from "lucide-react";

import {
  EmptyPanelState,
  ErrorAlert,
  PaginationControls,
} from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  getPolicyEnforcementLabel,
  isPolicyEnforced,
  POLICY_CATEGORY_LABELS,
  POLICY_ORIGIN_LABELS,
  POLICY_STATUS_LABELS,
} from "@/features/policies/labels";
import {
  POLICY_CATEGORIES,
  POLICY_STATUSES,
  type PolicyCategory,
  type PolicyRecord,
  type PolicyStatus,
} from "@/features/policies/provisional-contract";
import { cn } from "@/lib/utils";

export interface PolicyListPanelProps {
  policies: PolicyRecord[];
  total: number;
  limit: number;
  offset: number;
  selectedPolicyId: string | null;
  statusFilter: PolicyStatus | "";
  categoryFilter: PolicyCategory | "";
  searchFilter: string;
  contractPending: boolean;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: Error | null;
  onStatusFilterChange: (nextStatus: PolicyStatus | "") => void;
  onCategoryFilterChange: (nextCategory: PolicyCategory | "") => void;
  onSearchFilterChange: (nextSearch: string) => void;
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
  categoryFilter,
  searchFilter,
  contractPending,
  isLoading,
  isFetching,
  isError,
  error,
  onStatusFilterChange,
  onCategoryFilterChange,
  onSearchFilterChange,
  onClearFilters,
  onOffsetChange,
  onSelectPolicy,
  onCreateNew,
  onRetry,
}: PolicyListPanelProps) {
  const hasFilters = Boolean(statusFilter || categoryFilter || searchFilter);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="space-y-1">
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

        <div className="space-y-1">
          <Label htmlFor="policy-category-filter" className="text-[11px]">
            Category
          </Label>
          <Select
            id="policy-category-filter"
            value={categoryFilter}
            onChange={(event) =>
              onCategoryFilterChange(event.target.value as PolicyCategory | "")
            }
          >
            <option value="">All categories</option>
            {POLICY_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {POLICY_CATEGORY_LABELS[category]}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="policy-search-filter" className="text-[11px]">
            Search name or domain
          </Label>
          <Input
            id="policy-search-filter"
            value={searchFilter}
            onChange={(event) => onSearchFilterChange(event.target.value)}
            placeholder="e.g. youtube.com"
          />
        </div>
      </div>

      {hasFilters ? (
        <div className="flex justify-end">
          <Button type="button" variant="ghost" size="sm" onClick={onClearFilters}>
            Clear filters
          </Button>
        </div>
      ) : null}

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
              contractPending
                ? "No policies loaded (API contract pending)"
                : hasFilters
                  ? "No policies match the current filters"
                  : "No policies created yet"
            }
            description={
              contractPending
                ? "The M5 backend contract has not been committed yet. You can open the New Draft form to preview validation and workflow structure."
                : hasFilters
                  ? "Adjust your status, category, or search filter to see other policies."
                  : "Create a draft policy to define domain-level browser restrictions. Drafts are never enforced until you explicitly approve them."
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
              const enforced = isPolicyEnforced(policy);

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
                          <Badge
                            variant={enforced ? "default" : "outline"}
                          >
                            {POLICY_STATUS_LABELS[policy.status]}
                          </Badge>
                          <Badge variant="secondary">
                            {POLICY_CATEGORY_LABELS[policy.category]}
                          </Badge>
                          {policy.origin === "ai_suggested" ? (
                            <Badge variant="outline" className="gap-1">
                              <Sparkles className="h-3 w-3" />
                              {POLICY_ORIGIN_LABELS[policy.origin]}
                            </Badge>
                          ) : null}
                        </div>

                        <p className="font-mono text-[11px] text-muted-foreground">
                          {policy.domains.slice(0, 4).join(", ")}
                          {policy.domains.length > 4
                            ? ` +${policy.domains.length - 4} more`
                            : ""}
                        </p>
                      </div>

                      <span
                        className={cn(
                          "shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium",
                          enforced
                            ? "border-success-border bg-success-surface text-success-foreground"
                            : policy.active_override
                              ? "border-warning-border bg-warning-surface text-warning-foreground"
                              : "border-border bg-muted text-muted-foreground",
                        )}
                      >
                        {getPolicyEnforcementLabel(policy)}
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
