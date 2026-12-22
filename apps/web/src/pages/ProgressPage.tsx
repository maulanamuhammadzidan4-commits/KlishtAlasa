import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Calendar, Plus, Trophy } from "lucide-react";

import {
  EmptyPanelState,
  PageHeader,
  WorkspacePanel,
} from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AchievementDetailPanel,
  AchievementForm,
  AchievementListPanel,
  AchievementSummaryPanel,
  DEFAULT_ACHIEVEMENTS_LIMIT,
  getBrowserTimeZone,
  isSummaryPeriodTooLong,
  MAX_SUMMARY_PERIOD_DAYS,
  useAchievementsQuery,
  useAchievementSummaryQuery,
  useCreateAchievementMutation,
  useDeleteAchievementMutation,
  useUpdateAchievementMutation,
} from "@/features/achievements";
import {
  getPresetLocalDateRange,
  toUtcIsoPeriod,
  type LocalDateRange,
  type PeriodPreset,
} from "@/features/activities";
import { useGoalsQuery } from "@/features/goals";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { clampPageOffset } from "@/lib/pagination";
import type {
  Achievement,
  AchievementCategory,
  AchievementSummaryBucket,
  CreateAchievementInput,
  UpdateAchievementInput,
} from "@/types/achievements";

const PRESET_OPTIONS: Array<{
  id: Exclude<PeriodPreset, "custom">;
  label: string;
}> = [
  { id: "today", label: "Today" },
  { id: "last_7_days", label: "Last 7 Days" },
  { id: "last_30_days", label: "Last 30 Days" },
];

type RightPanelState =
  | { mode: "idle" }
  | { mode: "create" }
  | { mode: "detail"; achievementId: string }
  | { mode: "edit"; achievement: Achievement };

export function ProgressPage() {
  useDocumentTitle("Progress Tracker");

  const browserTimeZone = useMemo(() => getBrowserTimeZone(), []);
  const [preset, setPreset] = useState<PeriodPreset>("last_30_days");
  const [dateRange, setDateRange] = useState<LocalDateRange>(() =>
    getPresetLocalDateRange("last_30_days"),
  );
  const [categoryFilter, setCategoryFilter] = useState<
    AchievementCategory | ""
  >("");
  const [goalFilter, setGoalFilter] = useState("");
  const [bucket, setBucket] = useState<AchievementSummaryBucket>("week");
  const [limit, setLimit] = useState(DEFAULT_ACHIEVEMENTS_LIMIT);
  const [offset, setOffset] = useState(0);
  const [panelState, setPanelState] = useState<RightPanelState>({
    mode: "idle",
  });
  const [statusFeedback, setStatusFeedback] = useState<{
    achievementId: string;
    message: string;
  } | null>(null);

  const utcPeriod = useMemo(() => toUtcIsoPeriod(dateRange), [dateRange]);
  const isPeriodValid = Boolean(utcPeriod.start_at && utcPeriod.end_at);
  const summaryTooLong = isSummaryPeriodTooLong(
    utcPeriod.start_at,
    utcPeriod.end_at,
  );
  const summaryRangeError = summaryTooLong
    ? `Summary period cannot exceed ${MAX_SUMMARY_PERIOD_DAYS} days. Narrow the date range to load category totals and trends.`
    : undefined;

  const listParams = useMemo(
    () => ({
      ...(utcPeriod.start_at ? { start_at: utcPeriod.start_at } : {}),
      ...(utcPeriod.end_at ? { end_at: utcPeriod.end_at } : {}),
      ...(categoryFilter ? { category: categoryFilter } : {}),
      ...(goalFilter ? { goal_id: goalFilter } : {}),
      limit,
      offset,
    }),
    [
      categoryFilter,
      goalFilter,
      limit,
      offset,
      utcPeriod.end_at,
      utcPeriod.start_at,
    ],
  );

  const summaryParams = useMemo(
    () => ({
      start_at: utcPeriod.start_at ?? "",
      end_at: utcPeriod.end_at ?? "",
      ...(categoryFilter ? { category: categoryFilter } : {}),
      ...(goalFilter ? { goal_id: goalFilter } : {}),
      bucket,
      timezone: browserTimeZone,
    }),
    [
      browserTimeZone,
      bucket,
      categoryFilter,
      goalFilter,
      utcPeriod.end_at,
      utcPeriod.start_at,
    ],
  );

  const goalsQuery = useGoalsQuery({ limit: 100, offset: 0 });
  const achievementsQuery = useAchievementsQuery(listParams, isPeriodValid);
  const summaryQuery = useAchievementSummaryQuery(
    summaryParams,
    isPeriodValid && !summaryTooLong,
  );
  const createMutation = useCreateAchievementMutation();
  const updateMutation = useUpdateAchievementMutation();
  const deleteMutation = useDeleteAchievementMutation();

  const goals = useMemo(
    () => goalsQuery.data?.data ?? [],
    [goalsQuery.data?.data],
  );
  const goalsById = useMemo(
    () => new Map(goals.map((goal) => [goal.id, goal])),
    [goals],
  );

  const achievements = useMemo(
    () => achievementsQuery.data?.data ?? [],
    [achievementsQuery.data?.data],
  );
  const listMeta = achievementsQuery.data?.meta;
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

  const selectedAchievementId =
    panelState.mode === "detail"
      ? panelState.achievementId
      : panelState.mode === "edit"
        ? panelState.achievement.id
        : null;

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

  function openCreateMode() {
    createMutation.reset();
    updateMutation.reset();
    deleteMutation.reset();
    setStatusFeedback(null);
    setPanelState({ mode: "create" });
  }

  function openDetailMode(achievement: Achievement) {
    deleteMutation.reset();
    setStatusFeedback(null);
    setPanelState({ mode: "detail", achievementId: achievement.id });
  }

  function openEditMode(achievement: Achievement) {
    createMutation.reset();
    updateMutation.reset();
    deleteMutation.reset();
    setStatusFeedback(null);
    setPanelState({ mode: "edit", achievement });
  }

  async function handleCreate(payload: CreateAchievementInput) {
    try {
      const response = await createMutation.mutateAsync(payload);
      setStatusFeedback({
        achievementId: response.data.id,
        message: "Achievement recorded.",
      });
      setPanelState({ mode: "detail", achievementId: response.data.id });
    } catch {
      // Error state is exposed via createMutation.error and shown in AchievementForm.
    }
  }

  async function handleUpdate(
    achievementId: string,
    payload: UpdateAchievementInput,
  ) {
    try {
      const response = await updateMutation.mutateAsync({
        achievementId,
        payload,
      });
      setStatusFeedback({
        achievementId: response.data.id,
        message: "Achievement updated.",
      });
      setPanelState({ mode: "detail", achievementId: response.data.id });
    } catch {
      // Error state is exposed via updateMutation.error and shown in AchievementForm.
    }
  }

  async function handleDelete(achievementId: string): Promise<boolean> {
    try {
      await deleteMutation.mutateAsync(achievementId);
      setStatusFeedback(null);
      setPanelState({ mode: "idle" });
      return true;
    } catch {
      // Error state is exposed via deleteMutation.error and shown in AchievementDetailPanel.
      return false;
    }
  }

  const rightPanelTitle =
    panelState.mode === "create"
      ? "Record Achievement"
      : panelState.mode === "edit"
        ? "Edit Achievement"
        : "Achievement Detail";

  const rightPanelSubtitle =
    panelState.mode === "create"
      ? "Add a manually recorded outcome"
      : panelState.mode === "edit"
        ? "Update recorded details, quantity, or score"
        : "Inspect or permanently remove entry";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Progress Tracker"
        badge="Manual achievements"
        description="Record completed work and scores separately from observed time and mastery"
        actions={
          <Button type="button" size="sm" onClick={openCreateMode}>
            <Plus />
            Record Achievement
          </Button>
        }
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
                <Label htmlFor="achievement-start-date">Start Date</Label>
                <Input
                  id="achievement-start-date"
                  type="date"
                  value={dateRange.startDate}
                  aria-invalid={Boolean(utcPeriod.error)}
                  onChange={(event) =>
                    handleDateChange("startDate", event.target.value)
                  }
                  className="w-36"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="achievement-end-date">End Date</Label>
                <Input
                  id="achievement-end-date"
                  type="date"
                  value={dateRange.endDate}
                  aria-invalid={Boolean(utcPeriod.error)}
                  onChange={(event) =>
                    handleDateChange("endDate", event.target.value)
                  }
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
                onClick={() => handlePresetSelect("last_30_days")}
              >
                Reset to Last 30 Days
              </Button>
            </div>
          ) : null}
        </section>

        <AchievementSummaryPanel
          summary={summaryQuery.data?.data}
          bucket={bucket}
          browserTimeZone={browserTimeZone}
          isLoading={summaryQuery.isLoading}
          isError={summaryQuery.isError}
          error={summaryQuery.error}
          periodError={utcPeriod.error}
          summaryRangeError={summaryRangeError}
          activeCategory={categoryFilter}
          hasActiveGoalFilter={Boolean(goalFilter)}
          onBucketChange={setBucket}
          onRetry={() => {
            void summaryQuery.refetch();
          }}
        />

        <div className="grid min-h-0 grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
          <section aria-label="Achievement history" className="min-h-0">
            <WorkspacePanel
              title="Achievement History"
              subtitle="Manually entered outcomes, newest first"
              badge={achievementsQuery.isSuccess ? `${total} total` : undefined}
              icon={<Trophy className="h-3.5 w-3.5" />}
              className="h-full"
            >
              <AchievementListPanel
                achievements={achievements}
                goals={goals}
                goalsById={goalsById}
                total={total}
                limit={limit}
                offset={offset}
                selectedAchievementId={selectedAchievementId}
                categoryFilter={categoryFilter}
                goalFilter={goalFilter}
                isLoading={achievementsQuery.isLoading || isCorrectingOffset}
                isFetching={achievementsQuery.isFetching}
                isError={achievementsQuery.isError}
                error={achievementsQuery.error}
                periodError={utcPeriod.error}
                onCategoryFilterChange={(nextCategory) => {
                  setCategoryFilter(nextCategory);
                  setOffset(0);
                }}
                onGoalFilterChange={(nextGoalId) => {
                  setGoalFilter(nextGoalId);
                  setOffset(0);
                }}
                onClearFilters={() => {
                  setCategoryFilter("");
                  setGoalFilter("");
                  setOffset(0);
                }}
                onLimitChange={(nextLimit) => {
                  setLimit(nextLimit);
                  setOffset(0);
                }}
                onOffsetChange={setOffset}
                onSelectAchievement={openDetailMode}
                onEditAchievement={openEditMode}
                onCreateNew={openCreateMode}
                onRetry={() => {
                  void achievementsQuery.refetch();
                }}
              />
            </WorkspacePanel>
          </section>

          <aside aria-label="Achievement inspector" className="min-h-0">
            <WorkspacePanel
              title={rightPanelTitle}
              subtitle={rightPanelSubtitle}
              icon={<Trophy className="h-3.5 w-3.5" />}
              className="h-full"
            >
              {panelState.mode === "create" ? (
                <AchievementForm
                  key="create"
                  mode="create"
                  goals={goals}
                  goalsById={goalsById}
                  isSubmitting={createMutation.isPending}
                  submitError={createMutation.error}
                  onCreate={handleCreate}
                  onUpdate={handleUpdate}
                  onCancel={() => setPanelState({ mode: "idle" })}
                />
              ) : panelState.mode === "edit" ? (
                <AchievementForm
                  key={panelState.achievement.id}
                  mode="edit"
                  initialAchievement={panelState.achievement}
                  goals={goals}
                  goalsById={goalsById}
                  isSubmitting={updateMutation.isPending}
                  submitError={updateMutation.error}
                  onCreate={handleCreate}
                  onUpdate={handleUpdate}
                  onCancel={() =>
                    setPanelState({
                      mode: "detail",
                      achievementId: panelState.achievement.id,
                    })
                  }
                />
              ) : panelState.mode === "detail" ? (
                <AchievementDetailPanel
                  key={panelState.achievementId}
                  achievementId={panelState.achievementId}
                  goalsById={goalsById}
                  isDeleting={deleteMutation.isPending}
                  deleteError={deleteMutation.error}
                  successMessage={
                    statusFeedback?.achievementId === panelState.achievementId
                      ? statusFeedback.message
                      : null
                  }
                  onEdit={openEditMode}
                  onDelete={handleDelete}
                />
              ) : (
                <EmptyPanelState
                  icon={<Trophy className="h-5 w-5" />}
                  title="Select an achievement to inspect"
                  description="Choose any record from history to inspect its details, edit fields, or permanently delete it — or record a new achievement."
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
