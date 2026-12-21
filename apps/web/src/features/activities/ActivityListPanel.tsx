import { useState, type FormEvent } from "react";
import { Activity, Loader2, RefreshCw } from "lucide-react";

import { ErrorAlert, PaginationControls } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  ACTIVITY_CATEGORY_LABELS,
  ACTIVITY_SOURCE_LABELS,
  CLASSIFICATION_SOURCE_LABELS,
} from "@/features/activities/labels";
import {
  formatLocalTimeOnly,
  formatLocalTimestamp,
  formatObservedDuration,
} from "@/features/activities/period";
import { cn } from "@/lib/utils";
import {
  ACTIVITY_CATEGORIES,
  type ActivityCategory,
  type ActivityRecord,
} from "@/types/activities";

export interface ActivityListPanelProps {
  activities: ActivityRecord[];
  total: number;
  limit: number;
  offset: number;
  selectedActivityId: string | null;
  categoryFilter: ActivityCategory | "";
  domainFilter: string;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: Error | null;
  periodError?: string;
  onCategoryFilterChange: (category: ActivityCategory | "") => void;
  onDomainFilterApply: (domain: string) => void;
  onClearFilters: () => void;
  onLimitChange: (nextLimit: number) => void;
  onOffsetChange: (nextOffset: number) => void;
  onSelectActivity: (activity: ActivityRecord) => void;
  onRetry: () => void;
}

const PAGE_LIMIT_OPTIONS = [20, 50, 100] as const;

export function ActivityListPanel({
  activities,
  total,
  limit,
  offset,
  selectedActivityId,
  categoryFilter,
  domainFilter,
  isLoading,
  isFetching,
  isError,
  error,
  periodError,
  onCategoryFilterChange,
  onDomainFilterApply,
  onClearFilters,
  onLimitChange,
  onOffsetChange,
  onSelectActivity,
  onRetry,
}: ActivityListPanelProps) {
  const [domainInput, setDomainInput] = useState(domainFilter);
  const [prevSyncedDomain, setPrevSyncedDomain] = useState(domainFilter);

  if (domainFilter !== prevSyncedDomain) {
    setPrevSyncedDomain(domainFilter);
    setDomainInput(domainFilter);
  }

  const hasFilters = Boolean(categoryFilter || domainFilter);
  const isOffsetOutOfBounds =
    activities.length === 0 && total > 0 && offset >= total;

  function handleDomainSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = domainInput.trim();
    setDomainInput(trimmed);
    onDomainFilterApply(trimmed);
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) =>
              onCategoryFilterChange(e.target.value as ActivityCategory | "")
            }
            className="w-36"
          >
            <option value="">All categories</option>
            {ACTIVITY_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {ACTIVITY_CATEGORY_LABELS[category]}
              </option>
            ))}
          </Select>

          <form
            onSubmit={handleDomainSubmit}
            className="flex items-center gap-1.5"
          >
            <Input
              aria-label="Filter by domain"
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              placeholder="Domain (e.g. docs.python.org)"
              className="w-44 sm:w-48"
            />
            <Button type="submit" variant="outline" size="sm">
              Filter
            </Button>
          </form>

          {hasFilters ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setDomainInput("");
                onClearFilters();
              }}
            >
              Clear
            </Button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <Select
            aria-label="Events per page"
            value={String(limit)}
            onChange={(e) => onLimitChange(Number(e.target.value))}
            className="w-24"
          >
            {PAGE_LIMIT_OPTIONS.map((pageSize) => (
              <option key={pageSize} value={String(pageSize)}>
                {pageSize} / page
              </option>
            ))}
          </Select>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRetry}
            disabled={isFetching || Boolean(periodError)}
            aria-label="Refresh activities"
          >
            <RefreshCw className={cn(isFetching && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      {periodError ? (
        <p className="py-6 text-xs text-muted-foreground">
          Adjust the period dates above to load observed activity events.
        </p>
      ) : isLoading || isOffsetOutOfBounds ? (
        <div className="flex flex-1 items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading observed activities...</span>
        </div>
      ) : isError ? (
        <ErrorAlert
          title="Unable to load activities"
          error={error}
          onRetry={onRetry}
          className="p-4"
        />
      ) : activities.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-md border border-dashed bg-muted/20 px-4 py-12 text-center">
          <Activity className="mb-2 h-6 w-6 text-muted-foreground" />
          <p className="text-xs font-medium text-foreground">
            {hasFilters
              ? "No matching activity events"
              : "No observed browser activity"}
          </p>
          <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-muted-foreground">
            {hasFilters
              ? "Try adjusting or clearing the category and domain filters."
              : "No completed browser activity events started within the selected period."}
          </p>
          {hasFilters ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                setDomainInput("");
                onClearFilters();
              }}
            >
              Clear filters
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <ul className="flex-1 divide-y rounded-md border bg-background">
            {activities.map((activity) => {
              const isSelected = activity.id === selectedActivityId;

              return (
                <li
                  key={activity.id}
                  className={cn(
                    "transition-colors",
                    isSelected ? "bg-accent/70" : "hover:bg-accent/30",
                  )}
                >
                  <button
                    type="button"
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => onSelectActivity(activity)}
                    className="flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-mono text-xs font-semibold text-foreground">
                          {activity.domain}
                        </span>
                        <Badge variant="secondary">
                          {ACTIVITY_CATEGORY_LABELS[activity.category]}
                        </Badge>
                        <Badge
                          variant={
                            activity.classification_source === "user"
                              ? "default"
                              : "outline"
                          }
                        >
                          Source:{" "}
                          {
                            CLASSIFICATION_SOURCE_LABELS[
                              activity.classification_source
                            ]
                          }
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                        <span>
                          {formatLocalTimestamp(activity.started_at)} –{" "}
                          {formatLocalTimeOnly(activity.ended_at)}
                        </span>
                        <span>
                          {ACTIVITY_SOURCE_LABELS[activity.source]} ·{" "}
                          {activity.browser}
                        </span>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="text-xs font-semibold">
                        {formatObservedDuration(activity.duration_seconds)}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {activity.duration_seconds}s
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>

          <PaginationControls
            offset={offset}
            limit={limit}
            itemCount={activities.length}
            total={total}
            onOffsetChange={onOffsetChange}
          />
        </>
      )}
    </div>
  );
}
