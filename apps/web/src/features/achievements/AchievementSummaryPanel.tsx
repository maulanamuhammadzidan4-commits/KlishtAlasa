import { BarChart3, Info, Layers, Loader2, Trophy } from "lucide-react";

import { ErrorAlert, WorkspacePanel } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  ACHIEVEMENT_BUCKET_LABELS,
  ACHIEVEMENT_CATEGORY_LABELS,
  formatAchievementTimestamp,
  formatBucketLabel,
  formatNumberCompact,
  formatScoreRatio,
} from "@/features/achievements/labels";
import { cn } from "@/lib/utils";
import {
  ACHIEVEMENT_SUMMARY_BUCKETS,
  type AchievementCategory,
  type AchievementSummary,
  type AchievementSummaryBucket,
} from "@/types/achievements";

export interface AchievementSummaryPanelProps {
  summary?: AchievementSummary;
  bucket: AchievementSummaryBucket;
  browserTimeZone: string;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  periodError?: string;
  summaryRangeError?: string;
  activeCategory: AchievementCategory | "";
  hasActiveGoalFilter: boolean;
  onBucketChange: (bucket: AchievementSummaryBucket) => void;
  onRetry: () => void;
}

export function AchievementSummaryPanel({
  summary,
  bucket,
  browserTimeZone,
  isLoading,
  isError,
  error,
  periodError,
  summaryRangeError,
  activeCategory,
  hasActiveGoalFilter,
  onBucketChange,
  onRetry,
}: AchievementSummaryPanelProps) {
  const maxBucketCount =
    summary?.buckets?.reduce(
      (max, item) => Math.max(max, item.achievements),
      0,
    ) ?? 0;

  return (
    <WorkspacePanel
      title="Progress Summary"
      subtitle="Manually recorded outcomes by category and time bucket"
      badge={activeCategory || hasActiveGoalFilter ? "Filtered" : undefined}
      icon={<Trophy className="h-3.5 w-3.5" />}
      actions={
        <div className="flex items-center gap-1.5">
          <Label
            htmlFor="achievement-summary-bucket"
            className="text-[11px] font-medium text-muted-foreground"
          >
            Trend
          </Label>
          <Select
            id="achievement-summary-bucket"
            aria-label="Trend bucket"
            value={bucket}
            onChange={(event) =>
              onBucketChange(event.target.value as AchievementSummaryBucket)
            }
            className="h-7 w-32 text-[11px]"
          >
            {ACHIEVEMENT_SUMMARY_BUCKETS.map((option) => (
              <option key={option} value={option}>
                {ACHIEVEMENT_BUCKET_LABELS[option]}
              </option>
            ))}
          </Select>
        </div>
      }
    >
      {periodError || summaryRangeError ? (
        <p className="py-4 text-xs text-muted-foreground">
          {summaryRangeError ??
            "Adjust the period dates above to load the progress summary."}
        </p>
      ) : isLoading ? (
        <div
          className="flex items-center gap-2 py-6 text-xs text-muted-foreground"
          aria-live="polite"
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading progress summary...</span>
        </div>
      ) : isError ? (
        <ErrorAlert
          title="Unable to load progress summary"
          error={error}
          onRetry={onRetry}
        />
      ) : summary ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-md border bg-background p-3">
              <div className="text-[11px] font-medium text-muted-foreground">
                Recorded Achievements
              </div>
              <div className="mt-1 text-lg font-semibold tracking-tight">
                {summary.total_achievements}
              </div>
              <div className="mt-0.5 text-[10px] text-muted-foreground">
                Manual entries in selected period
              </div>
            </div>

            <div className="rounded-md border bg-background p-3">
              <div className="text-[11px] font-medium text-muted-foreground">
                Categories Shown
              </div>
              <div className="mt-1 text-lg font-semibold tracking-tight">
                {summary.by_category.length}
              </div>
              <div className="mt-0.5 text-[10px] text-muted-foreground">
                {summary.filters.category
                  ? ACHIEVEMENT_CATEGORY_LABELS[summary.filters.category]
                  : "All 5 categories"}
              </div>
            </div>

            <div className="rounded-md border bg-background p-3">
              <div className="text-[11px] font-medium text-muted-foreground">
                Period & Bucket Timezone
              </div>
              <div className="mt-1 truncate text-xs font-semibold">
                {formatAchievementTimestamp(summary.period.start_at)} –{" "}
                {formatAchievementTimestamp(summary.period.end_at)}
              </div>
              <div className="mt-1 text-[10px] text-muted-foreground">
                Basis: manual achievements · {summary.timezone || browserTimeZone}
              </div>
            </div>
          </div>

          <div
            role="note"
            className="flex items-start gap-2 rounded-md border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground"
          >
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {summary.note} Quantities are summed separately per category and
              exact unit, and never converted into time or scores.
            </span>
          </div>

          <section aria-label="Category totals" className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <Layers className="h-3.5 w-3.5" />
              <span>By Category</span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
              {summary.by_category.map((row) => (
                <div
                  key={row.category}
                  className="flex flex-col gap-2 rounded-md border bg-background p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      {ACHIEVEMENT_CATEGORY_LABELS[row.category]}
                    </span>
                    <Badge
                      variant={row.achievements > 0 ? "secondary" : "muted"}
                    >
                      {row.achievements}{" "}
                      {row.achievements === 1 ? "entry" : "entries"}
                    </Badge>
                  </div>

                  <div className="space-y-1 text-[11px]">
                    <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      Quantities (by unit)
                    </div>
                    {row.quantities.length === 0 ? (
                      <p className="text-muted-foreground">
                        No quantities recorded
                      </p>
                    ) : (
                      <ul className="space-y-0.5">
                        {row.quantities.map((qty) => (
                          <li
                            key={qty.unit}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="font-medium text-foreground">
                              {formatNumberCompact(qty.total)} {qty.unit}
                            </span>
                            <span className="text-[10px] text-muted-foreground">
                              {qty.entries}{" "}
                              {qty.entries === 1 ? "entry" : "entries"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="space-y-1 border-t pt-2 text-[11px]">
                    <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      Recorded score ratio (not mastery)
                    </div>
                    {row.scores ? (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-foreground">
                            {formatNumberCompact(row.scores.total_score)} /{" "}
                            {formatNumberCompact(row.scores.total_score_max)}
                          </span>
                          <span className="font-mono text-[11px] font-semibold">
                            {formatScoreRatio(row.scores.score_ratio)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-chart-track">
                          <div
                            className="h-full rounded-full bg-chart-1"
                            style={{
                              width: `${Math.max(0, Math.min(100, row.scores.score_ratio * 100))}%`,
                            }}
                          />
                        </div>
                        <p className="text-[10px] text-muted-foreground">
                          From {row.scores.entries} scored{" "}
                          {row.scores.entries === 1 ? "entry" : "entries"} only
                        </p>
                      </div>
                    ) : (
                      <p className="text-muted-foreground">
                        No scored entries
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {summary.bucket !== "none" && summary.buckets ? (
            <section aria-label="Achievement trend" className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <BarChart3 className="h-3.5 w-3.5" />
                  <span>
                    {ACHIEVEMENT_BUCKET_LABELS[summary.bucket]} Trend (
                    {summary.timezone})
                  </span>
                </div>
                <span className="text-[10px] text-muted-foreground">
                  Counts recorded achievements, never duration
                </span>
              </div>

              {summary.buckets.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No buckets returned for this period.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-md border bg-background p-3">
                  <ul className="space-y-1.5">
                    {summary.buckets.map((item) => {
                      const pct =
                        maxBucketCount > 0
                          ? (item.achievements / maxBucketCount) * 100
                          : 0;
                      return (
                        <li
                          key={item.start_date}
                          className="grid grid-cols-[112px_minmax(60px,1fr)_36px] items-center gap-2 text-[11px]"
                        >
                          <span className="truncate font-mono text-[10px] text-muted-foreground">
                            {formatBucketLabel(item.start_date, summary.bucket)}
                          </span>
                          <div className="h-2.5 overflow-hidden rounded-full bg-chart-track">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all",
                                item.achievements > 0
                                  ? "bg-chart-1"
                                  : "bg-transparent",
                              )}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-right font-mono text-[10px] font-medium text-foreground">
                            {item.achievements}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>
          ) : null}
        </div>
      ) : null}
    </WorkspacePanel>
  );
}
