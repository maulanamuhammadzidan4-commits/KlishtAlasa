import { Clock, Globe, Info, Layers, Loader2 } from "lucide-react";

import { ErrorAlert, WorkspacePanel } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { ACTIVITY_CATEGORY_LABELS } from "@/features/activities/labels";
import {
  formatLocalTimestamp,
  formatObservedDuration,
} from "@/features/activities/period";
import { cn } from "@/lib/utils";
import type { ActivitySummary } from "@/types/activities";

export interface ActivitySummaryPanelProps {
  summary?: ActivitySummary;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  periodError?: string;
  activeDomain?: string;
  hasActiveListFilters?: boolean;
  onRetry: () => void;
  onSelectDomain?: (domain: string) => void;
}

function formatShare(part: number, total: number): string {
  if (total <= 0) {
    return "0%";
  }
  const pct = Math.round((part / total) * 100);
  return `${pct}%`;
}

export function ActivitySummaryPanel({
  summary,
  isLoading,
  isError,
  error,
  periodError,
  activeDomain,
  hasActiveListFilters = false,
  onRetry,
  onSelectDomain,
}: ActivitySummaryPanelProps) {
  return (
    <WorkspacePanel
      title="Activity Summary"
      subtitle="Observed browser foreground duration and breakdowns"
      badge={hasActiveListFilters ? "Full period totals" : undefined}
      icon={<Clock className="h-3.5 w-3.5" />}
    >
      {periodError ? (
        <p className="py-4 text-xs text-muted-foreground">
          Adjust the period dates above to load the activity summary.
        </p>
      ) : isLoading ? (
        <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading activity summary...</span>
        </div>
      ) : isError ? (
        <ErrorAlert
          title="Unable to load activity summary"
          error={error}
          onRetry={onRetry}
        />
      ) : summary ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-md border bg-background p-3">
              <div className="text-[11px] font-medium text-muted-foreground">
                Observed Browser Duration
              </div>
              <div className="mt-1 text-lg font-semibold tracking-tight">
                {formatObservedDuration(summary.total_observed_duration_seconds)}
              </div>
              <div className="mt-0.5 text-[10px] text-muted-foreground">
                {summary.total_observed_duration_seconds}s foreground total
              </div>
            </div>

            <div className="rounded-md border bg-background p-3">
              <div className="text-[11px] font-medium text-muted-foreground">
                Observed Events
              </div>
              <div className="mt-1 text-lg font-semibold tracking-tight">
                {summary.event_count}
              </div>
              <div className="mt-0.5 text-[10px] text-muted-foreground">
                Started in selected period
              </div>
            </div>

            <div className="rounded-md border bg-background p-3">
              <div className="text-[11px] font-medium text-muted-foreground">
                Distinct Domains
              </div>
              <div className="mt-1 text-lg font-semibold tracking-tight">
                {summary.domain_count}
              </div>
              <div className="mt-0.5 truncate text-[10px] text-muted-foreground">
                {formatLocalTimestamp(summary.period.start_at)} –{" "}
                {formatLocalTimestamp(summary.period.end_at)}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-md border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Observed browser activity only. Duration does not prove attention
              or learning. Events are filtered by start time without clipping
              across period boundaries.
              {hasActiveListFilters
                ? " Summary totals reflect the entire selected period across all categories and domains."
                : ""}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            <section
              aria-label="Category breakdown"
              className="rounded-md border bg-background p-3"
            >
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Layers className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Category Breakdown</span>
                </div>
                <Badge variant="outline">6 categories</Badge>
              </div>

              <ul className="space-y-2">
                {summary.by_category.map((item) => {
                  const widthPct =
                    summary.total_observed_duration_seconds > 0
                      ? Math.min(
                          100,
                          Math.round(
                            (item.duration_seconds /
                              summary.total_observed_duration_seconds) *
                              100,
                          ),
                        )
                      : 0;

                  return (
                    <li key={item.category} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium">
                          {ACTIVITY_CATEGORY_LABELS[item.category]}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {formatObservedDuration(item.duration_seconds)} ·{" "}
                          {item.event_count}{" "}
                          {item.event_count === 1 ? "event" : "events"} (
                          {formatShare(
                            item.duration_seconds,
                            summary.total_observed_duration_seconds,
                          )}
                          )
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-chart-track">
                        <div
                          className="h-full rounded-full bg-chart-1 transition-all"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section
              aria-label="Domain breakdown"
              className="rounded-md border bg-background p-3"
            >
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Domain Breakdown</span>
                </div>
                <Badge variant="outline">
                  {summary.domain_count > summary.by_domain.length
                    ? `Top ${summary.by_domain.length} of ${summary.domain_count}`
                    : `${summary.by_domain.length} ${summary.by_domain.length === 1 ? "domain" : "domains"}`}
                </Badge>
              </div>

              {summary.by_domain.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No observed domains in this period.
                </p>
              ) : (
                <ul className="divide-y">
                  {summary.by_domain.map((item) => {
                    const isActiveDomain = activeDomain === item.domain;

                    return (
                      <li
                        key={item.domain}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-sm px-1 py-1.5 text-xs",
                          isActiveDomain && "bg-accent/60",
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          {onSelectDomain ? (
                            <button
                              type="button"
                              aria-pressed={isActiveDomain}
                              onClick={() => onSelectDomain(item.domain)}
                              className="truncate rounded-sm font-mono text-[11px] font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              title={
                                isActiveDomain
                                  ? `Clear domain filter (${item.domain})`
                                  : `Filter activity list by ${item.domain}`
                              }
                            >
                              {item.domain}
                            </button>
                          ) : (
                            <span className="truncate font-mono text-[11px] font-medium">
                              {item.domain}
                            </span>
                          )}
                          {isActiveDomain ? (
                            <Badge variant="secondary">Filtered</Badge>
                          ) : null}
                        </div>
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          {formatObservedDuration(item.duration_seconds)} ·{" "}
                          {item.event_count}{" "}
                          {item.event_count === 1 ? "event" : "events"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>
      ) : null}
    </WorkspacePanel>
  );
}
