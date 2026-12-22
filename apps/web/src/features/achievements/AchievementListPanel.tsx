import { Loader2, Pencil, Plus, RefreshCw, Trophy } from "lucide-react";

import {
  EmptyPanelState,
  ErrorAlert,
  PaginationControls,
} from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import {
  ACHIEVEMENT_CATEGORY_LABELS,
  formatAchievementTimestamp,
  formatNumberCompact,
} from "@/features/achievements/labels";
import { cn } from "@/lib/utils";
import {
  ACHIEVEMENT_CATEGORIES,
  type Achievement,
  type AchievementCategory,
} from "@/types/achievements";
import type { Goal } from "@/types/goals";

export interface AchievementListPanelProps {
  achievements: Achievement[];
  goals: Goal[];
  goalsById: Map<string, Goal>;
  total: number;
  limit: number;
  offset: number;
  selectedAchievementId: string | null;
  categoryFilter: AchievementCategory | "";
  goalFilter: string;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: Error | null;
  periodError?: string;
  onCategoryFilterChange: (category: AchievementCategory | "") => void;
  onGoalFilterChange: (goalId: string) => void;
  onClearFilters: () => void;
  onLimitChange: (nextLimit: number) => void;
  onOffsetChange: (nextOffset: number) => void;
  onSelectAchievement: (achievement: Achievement) => void;
  onEditAchievement: (achievement: Achievement) => void;
  onCreateNew: () => void;
  onRetry: () => void;
}

const PAGE_LIMIT_OPTIONS = [20, 50, 100] as const;

export function AchievementListPanel({
  achievements,
  goals,
  goalsById,
  total,
  limit,
  offset,
  selectedAchievementId,
  categoryFilter,
  goalFilter,
  isLoading,
  isFetching,
  isError,
  error,
  periodError,
  onCategoryFilterChange,
  onGoalFilterChange,
  onClearFilters,
  onLimitChange,
  onOffsetChange,
  onSelectAchievement,
  onEditAchievement,
  onCreateNew,
  onRetry,
}: AchievementListPanelProps) {
  const hasFilters = Boolean(categoryFilter || goalFilter);
  const isOffsetOutOfBounds =
    achievements.length === 0 && total > 0 && offset >= total;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(event) =>
              onCategoryFilterChange(
                event.target.value as AchievementCategory | "",
              )
            }
            className="w-36"
          >
            <option value="">All categories</option>
            {ACHIEVEMENT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {ACHIEVEMENT_CATEGORY_LABELS[category]}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filter by goal"
            value={goalFilter}
            onChange={(event) => onGoalFilterChange(event.target.value)}
            className="w-44"
          >
            <option value="">All goals</option>
            {goals.map((goal) => (
              <option key={goal.id} value={goal.id}>
                {goal.title}
                {goal.status === "archived" ? " (Archived)" : ""}
              </option>
            ))}
          </Select>

          {hasFilters ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClearFilters}
            >
              Clear
            </Button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <Select
            aria-label="Items per page"
            value={String(limit)}
            onChange={(event) => onLimitChange(Number(event.target.value))}
            className="w-24"
          >
            {PAGE_LIMIT_OPTIONS.map((size) => (
              <option key={size} value={String(size)}>
                {size} / page
              </option>
            ))}
          </Select>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRetry}
            disabled={isFetching || Boolean(periodError)}
            aria-label="Refresh achievements"
          >
            <RefreshCw className={cn(isFetching && "animate-spin")} />
          </Button>
        </div>
      </div>

      {periodError ? (
        <p className="py-4 text-xs text-muted-foreground">
          Adjust the period dates above to load achievements.
        </p>
      ) : isLoading ? (
        <div
          className="flex flex-1 flex-col gap-2 py-2"
          aria-live="polite"
          aria-busy="true"
        >
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Loading achievements...</span>
          </div>
          <div className="h-16 animate-pulse rounded-md bg-muted/60" />
          <div className="h-16 animate-pulse rounded-md bg-muted/60" />
        </div>
      ) : isError ? (
        <ErrorAlert
          title="Unable to load achievements"
          error={error}
          onRetry={onRetry}
        />
      ) : isOffsetOutOfBounds ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center text-xs text-muted-foreground">
          <p>This page is beyond the available results.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOffsetChange(0)}
          >
            Back to first page
          </Button>
        </div>
      ) : achievements.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6">
          <EmptyPanelState
            icon={<Trophy className="h-5 w-5" />}
            title={
              hasFilters
                ? "No matching achievements"
                : "No achievements recorded in this period"
            }
            description={
              hasFilters
                ? "Try clearing your category or goal filter, or expanding the selected date range."
                : "Record completed study work or practice results manually to track outcomes separately from observed time."
            }
            className="h-auto w-full max-w-md"
          />
          <Button type="button" size="sm" onClick={onCreateNew}>
            <Plus />
            Record Achievement
          </Button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <ul
            aria-label="Achievements"
            className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto pr-0.5"
          >
            {achievements.map((achievement) => {
              const isSelected = achievement.id === selectedAchievementId;
              const linkedGoal = achievement.goal_id
                ? goalsById.get(achievement.goal_id)
                : undefined;

              return (
                <li
                  key={achievement.id}
                  className={cn(
                    "group flex items-start justify-between gap-2 rounded-md border bg-background p-2.5 transition-colors",
                    isSelected
                      ? "border-primary/40 bg-accent/60"
                      : "hover:bg-accent/40",
                  )}
                >
                  <button
                    type="button"
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => onSelectAchievement(achievement)}
                    className="flex min-w-0 flex-1 flex-col gap-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary">
                        {ACHIEVEMENT_CATEGORY_LABELS[achievement.category]}
                      </Badge>
                      {achievement.quantity !== null && achievement.unit ? (
                        <Badge variant="outline">
                          {formatNumberCompact(achievement.quantity)}{" "}
                          {achievement.unit}
                        </Badge>
                      ) : null}
                      {achievement.score !== null &&
                      achievement.score_max !== null ? (
                        <Badge variant="outline" className="font-mono">
                          {formatNumberCompact(achievement.score)}/
                          {formatNumberCompact(achievement.score_max)}
                        </Badge>
                      ) : null}
                    </div>

                    <p className="truncate text-xs font-semibold text-foreground">
                      {achievement.title}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
                      <time dateTime={achievement.achieved_at}>
                        {formatAchievementTimestamp(achievement.achieved_at)}
                      </time>
                      {achievement.goal_id ? (
                        <span className="truncate">
                          · Goal:{" "}
                          {linkedGoal?.title ??
                            `${achievement.goal_id.slice(0, 8)}…`}
                        </span>
                      ) : null}
                    </div>
                  </button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => onEditAchievement(achievement)}
                    aria-label={`Edit ${achievement.title}`}
                    className="shrink-0"
                  >
                    <Pencil />
                  </Button>
                </li>
              );
            })}
          </ul>

          <div className="border-t pt-2">
            <PaginationControls
              offset={offset}
              limit={limit}
              itemCount={achievements.length}
              total={total}
              onOffsetChange={onOffsetChange}
            />
          </div>
        </div>
      )}
    </div>
  );
}
