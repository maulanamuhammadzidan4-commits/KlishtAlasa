import { useEffect, useMemo, useState } from "react";
import { Activity, AlertCircle, Calendar } from "lucide-react";

import {
  EmptyPanelState,
  PageHeader,
  WorkspacePanel,
} from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ActivityDetailPanel,
  ActivityListPanel,
  ActivitySummaryPanel,
  getPresetLocalDateRange,
  toUtcIsoPeriod,
  useActivitiesQuery,
  useActivitySummaryQuery,
  useRemoveDomainOverrideMutation,
  useUpdateActivityClassificationMutation,
  type LocalDateRange,
  type PeriodPreset,
} from "@/features/activities";
import {
  DEFAULT_ACTIVITIES_LIMIT,
  DEFAULT_SUMMARY_DOMAIN_LIMIT,
} from "@/features/activities/api";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { clampPageOffset } from "@/lib/pagination";
import type { ActivityCategory, ActivityRecord } from "@/types/activities";

const PRESET_OPTIONS: Array<{
  id: Exclude<PeriodPreset, "custom">;
  label: string;
}> = [
  { id: "today", label: "Today" },
  { id: "last_7_days", label: "Last 7 Days" },
  { id: "last_30_days", label: "Last 30 Days" },
];

export function ActivitiesPage() {
  useDocumentTitle("Activity Monitor");

  const [preset, setPreset] = useState<PeriodPreset>("today");
  const [dateRange, setDateRange] = useState<LocalDateRange>(() =>
    getPresetLocalDateRange("today"),
  );
  const [categoryFilter, setCategoryFilter] = useState<ActivityCategory | "">(
    "",
  );
  const [domainFilter, setDomainFilter] = useState("");
  const [limit, setLimit] = useState(DEFAULT_ACTIVITIES_LIMIT);
  const [offset, setOffset] = useState(0);
  const [selectedActivitySnapshot, setSelectedActivitySnapshot] =
    useState<ActivityRecord | null>(null);
  const [lastUpdatedBanner, setLastUpdatedBanner] = useState<{
    activityId: string;
    category: ActivityCategory;
  } | null>(null);

  const utcPeriod = useMemo(() => toUtcIsoPeriod(dateRange), [dateRange]);
  const isPeriodValid = Boolean(utcPeriod.start_at && utcPeriod.end_at);

  const listParams = useMemo(
    () => ({
      ...(utcPeriod.start_at ? { start_at: utcPeriod.start_at } : {}),
      ...(utcPeriod.end_at ? { end_at: utcPeriod.end_at } : {}),
      ...(categoryFilter ? { category: categoryFilter } : {}),
      ...(domainFilter ? { domain: domainFilter } : {}),
      limit,
      offset,
    }),
    [categoryFilter, domainFilter, limit, offset, utcPeriod.end_at, utcPeriod.start_at],
  );

  const summaryParams = useMemo(
    () => ({
      start_at: utcPeriod.start_at ?? "",
      end_at: utcPeriod.end_at ?? "",
      domain_limit: DEFAULT_SUMMARY_DOMAIN_LIMIT,
    }),
    [utcPeriod.end_at, utcPeriod.start_at],
  );

  const activitiesQuery = useActivitiesQuery(listParams, isPeriodValid);
  const summaryQuery = useActivitySummaryQuery(summaryParams, isPeriodValid);
  const updateClassificationMutation =
    useUpdateActivityClassificationMutation();
  const removeOverrideMutation = useRemoveDomainOverrideMutation();
  const [lastReset, setLastReset] = useState<{
    activityId: string;
    domain: string;
    affectedActivities: number;
  } | null>(null);

  const activities = useMemo(
    () => activitiesQuery.data?.data ?? [],
    [activitiesQuery.data?.data],
  );
  const listMeta = activitiesQuery.data?.meta;
  const total = listMeta?.total ?? 0;

  const clampedOffset = useMemo(() => {
    if (!listMeta || listMeta.offset !== offset || listMeta.limit !== limit) {
      return offset;
    }
    return clampPageOffset(offset, limit, listMeta.total);
  }, [limit, listMeta, offset]);

  const isCorrectingOffset = clampedOffset !== offset;

  useEffect(() => {
    if (isCorrectingOffset) {
      setOffset(clampedOffset);
    }
  }, [clampedOffset, isCorrectingOffset]);

  const selectedActivity = useMemo(() => {
    if (!selectedActivitySnapshot) {
      return null;
    }
    return (
      activities.find((item) => item.id === selectedActivitySnapshot.id) ??
      selectedActivitySnapshot
    );
  }, [activities, selectedActivitySnapshot]);

  function handlePresetSelect(nextPreset: Exclude<PeriodPreset, "custom">) {
    setPreset(nextPreset);
    setDateRange(getPresetLocalDateRange(nextPreset));
    setOffset(0);
  }

  function handleDateChange(field: "startDate" | "endDate", value: string) {
    setPreset("custom");
    setDateRange((prev) => ({ ...prev, [field]: value }));
    setOffset(0);
  }

  function handleSelectActivity(activity: ActivityRecord) {
    updateClassificationMutation.reset();
    removeOverrideMutation.reset();
    setLastUpdatedBanner(null);
    setLastReset(null);
    setSelectedActivitySnapshot(activity);
  }

  async function handleUpdateClassification(
    activityId: string,
    category: ActivityCategory,
  ) {
    removeOverrideMutation.reset();
    setLastReset(null);
    try {
      const response = await updateClassificationMutation.mutateAsync({
        activityId,
        payload: { category },
      });
      setSelectedActivitySnapshot(response.data);
      setLastUpdatedBanner({
        activityId: response.data.id,
        category: response.data.category,
      });
    } catch {
      // Error state is exposed via updateClassificationMutation.error and shown in ActivityDetailPanel.
    }
  }

  async function handleResetDomainClassification(activity: ActivityRecord) {
    updateClassificationMutation.reset();
    setLastUpdatedBanner(null);
    setLastReset(null);
    try {
      const { removed, activity: refreshed } =
        await removeOverrideMutation.mutateAsync({
          domain: activity.domain,
          activityId: activity.id,
        });
      if (refreshed) {
        setSelectedActivitySnapshot(refreshed);
        setLastReset({
          activityId: refreshed.id,
          domain: removed.domain,
          affectedActivities: removed.affected_activities,
        });
      } else {
        // Not among the domain's most recent events any more: do not show stale data.
        setSelectedActivitySnapshot(null);
      }
    } catch {
      // Error state is exposed via removeOverrideMutation.error and shown in ActivityDetailPanel.
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Activity Monitor"
        badge="Browser-only"
        description="Observed browser foreground events and persistent per-domain manual classification"
      />

      <div className="min-h-0 flex-1 space-y-3.5 overflow-auto p-3.5">
        <section
          aria-label="Period selector"
          className="space-y-2 rounded-lg border bg-card px-3.5 py-2.5 shadow-xs"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Calendar className="h-3.5 w-3.5" />
                Period
              </span>
              {PRESET_OPTIONS.map((option) => (
                <Button
                  key={option.id}
                  type="button"
                  variant={preset === option.id ? "default" : "outline"}
                  size="sm"
                  onClick={() => handlePresetSelect(option.id)}
                >
                  {option.label}
                </Button>
              ))}
            </div>

            <div className="flex flex-wrap items-end gap-2.5">
              <div className="space-y-1">
                <Label htmlFor="activity-start-date">Start Date</Label>
                <Input
                  id="activity-start-date"
                  type="date"
                  value={dateRange.startDate}
                  aria-invalid={Boolean(utcPeriod.error)}
                  onChange={(e) => handleDateChange("startDate", e.target.value)}
                  className="w-36"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="activity-end-date">End Date</Label>
                <Input
                  id="activity-end-date"
                  type="date"
                  value={dateRange.endDate}
                  aria-invalid={Boolean(utcPeriod.error)}
                  onChange={(e) => handleDateChange("endDate", e.target.value)}
                  className="w-36"
                />
              </div>
            </div>
          </div>

          {utcPeriod.error ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger-border bg-danger-surface px-3 py-2 text-xs text-danger-foreground"
            >
              <span className="flex items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                {utcPeriod.error}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handlePresetSelect("today")}
              >
                Reset to Today
              </Button>
            </div>
          ) : null}
        </section>

        <ActivitySummaryPanel
          summary={summaryQuery.data?.data}
          isLoading={summaryQuery.isLoading}
          isError={summaryQuery.isError}
          error={summaryQuery.error}
          periodError={utcPeriod.error}
          activeDomain={domainFilter}
          hasActiveListFilters={Boolean(categoryFilter || domainFilter)}
          onRetry={() => {
            void summaryQuery.refetch();
          }}
          onSelectDomain={(domain) => {
            setDomainFilter((prev) => (prev === domain ? "" : domain));
            setOffset(0);
          }}
        />

        <div className="grid min-h-0 grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
          <section aria-label="Activity event list" className="min-h-0">
            <WorkspacePanel
              title="Activity Events"
              subtitle="Completed browser foreground sessions"
              badge={activitiesQuery.isSuccess ? `${total} total` : undefined}
              icon={<Activity className="h-3.5 w-3.5" />}
              className="h-full"
            >
              <ActivityListPanel
                activities={activities}
                total={total}
                limit={limit}
                offset={offset}
                selectedActivityId={selectedActivity?.id ?? null}
                categoryFilter={categoryFilter}
                domainFilter={domainFilter}
                isLoading={activitiesQuery.isLoading || isCorrectingOffset}
                isFetching={activitiesQuery.isFetching}
                isError={activitiesQuery.isError}
                error={activitiesQuery.error}
                periodError={utcPeriod.error}
                onCategoryFilterChange={(nextCategory) => {
                  setCategoryFilter(nextCategory);
                  setOffset(0);
                }}
                onDomainFilterApply={(nextDomain) => {
                  setDomainFilter(nextDomain);
                  setOffset(0);
                }}
                onClearFilters={() => {
                  setCategoryFilter("");
                  setDomainFilter("");
                  setOffset(0);
                }}
                onLimitChange={(nextLimit) => {
                  setLimit(nextLimit);
                  setOffset(0);
                }}
                onOffsetChange={setOffset}
                onSelectActivity={handleSelectActivity}
                onRetry={() => {
                  void activitiesQuery.refetch();
                }}
              />
            </WorkspacePanel>
          </section>

          <aside aria-label="Activity detail and classification" className="min-h-0">
            <WorkspacePanel
              title="Event Detail & Classification"
              subtitle="Inspect metadata and classify the domain"
              icon={<Activity className="h-3.5 w-3.5" />}
              className="h-full"
            >
              {selectedActivity ? (
                <ActivityDetailPanel
                  key={selectedActivity.id}
                  activity={selectedActivity}
                  isUpdating={updateClassificationMutation.isPending}
                  updateError={updateClassificationMutation.error}
                  lastUpdatedCategory={
                    lastUpdatedBanner?.activityId === selectedActivity.id
                      ? lastUpdatedBanner.category
                      : null
                  }
                  onUpdateClassification={handleUpdateClassification}
                  isResetting={removeOverrideMutation.isPending}
                  resetError={removeOverrideMutation.error}
                  lastReset={
                    lastReset?.activityId === selectedActivity.id
                      ? {
                          domain: lastReset.domain,
                          affectedActivities: lastReset.affectedActivities,
                        }
                      : null
                  }
                  onResetDomainClassification={handleResetDomainClassification}
                />
              ) : (
                <EmptyPanelState
                  icon={<Activity className="h-5 w-5" />}
                  title="Select an activity event"
                  description="Choose any event from the list to inspect its observed timing metadata and set the category for its domain."
                  className="min-h-[260px]"
                />
              )}
            </WorkspacePanel>
          </aside>
        </div>
      </div>
    </div>
  );
}
