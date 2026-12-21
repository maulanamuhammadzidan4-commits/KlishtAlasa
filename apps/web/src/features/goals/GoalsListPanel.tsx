import { Loader2, Pencil, Plus, RefreshCw, Target } from "lucide-react";

import { ErrorAlert, PaginationControls } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import {
  GOAL_CATEGORY_LABELS,
  GOAL_PRIORITY_LABELS,
  GOAL_STATUS_LABELS,
} from "@/features/goals/labels";
import { cn } from "@/lib/utils";
import {
  GOAL_CATEGORIES,
  GOAL_STATUSES,
  type Goal,
  type GoalCategory,
  type GoalStatus,
} from "@/types/goals";

export interface GoalsListPanelProps {
  goals: Goal[];
  goalsById: Map<string, Goal>;
  total: number;
  limit: number;
  offset: number;
  selectedGoalId: string | null;
  categoryFilter: GoalCategory | "";
  statusFilter: GoalStatus | "";
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: Error | null;
  onCategoryFilterChange: (category: GoalCategory | "") => void;
  onStatusFilterChange: (status: GoalStatus | "") => void;
  onClearFilters: () => void;
  onLimitChange: (nextLimit: number) => void;
  onOffsetChange: (nextOffset: number) => void;
  onSelectGoal: (goal: Goal) => void;
  onEditGoal: (goal: Goal) => void;
  onCreateNew: () => void;
  onRetry: () => void;
}

const PAGE_LIMIT_OPTIONS = [20, 50, 100] as const;

export function GoalsListPanel({
  goals,
  goalsById,
  total,
  limit,
  offset,
  selectedGoalId,
  categoryFilter,
  statusFilter,
  isLoading,
  isFetching,
  isError,
  error,
  onCategoryFilterChange,
  onStatusFilterChange,
  onClearFilters,
  onLimitChange,
  onOffsetChange,
  onSelectGoal,
  onEditGoal,
  onCreateNew,
  onRetry,
}: GoalsListPanelProps) {
  const hasFilters = Boolean(categoryFilter || statusFilter);
  const isOffsetOutOfBounds = goals.length === 0 && total > 0 && offset >= total;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) =>
              onCategoryFilterChange(e.target.value as GoalCategory | "")
            }
            className="w-36"
          >
            <option value="">All categories</option>
            {GOAL_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {GOAL_CATEGORY_LABELS[category]}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) =>
              onStatusFilterChange(e.target.value as GoalStatus | "")
            }
            className="w-32"
          >
            <option value="">All statuses</option>
            {GOAL_STATUSES.map((status) => (
              <option key={status} value={status}>
                {GOAL_STATUS_LABELS[status]}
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
            aria-label="Goals per page"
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
            disabled={isFetching}
            aria-label="Refresh goals"
          >
            <RefreshCw className={cn(isFetching && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      {isLoading || isOffsetOutOfBounds ? (
        <div className="flex flex-1 items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading goals...</span>
        </div>
      ) : isError ? (
        <ErrorAlert
          title="Unable to load goals"
          error={error}
          onRetry={onRetry}
          className="p-4"
        />
      ) : goals.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-md border border-dashed bg-muted/20 px-4 py-12 text-center">
          <Target className="mb-2 h-6 w-6 text-muted-foreground" />
          <p className="text-xs font-medium text-foreground">
            {hasFilters ? "No matching goals found" : "No goals yet"}
          </p>
          <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-muted-foreground">
            {hasFilters
              ? "Try adjusting or clearing the category and status filters."
              : "Create your first MEXT Senshu preparation goal to start structuring study targets."}
          </p>
          {hasFilters ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={onClearFilters}
            >
              Clear filters
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              className="mt-3"
              onClick={onCreateNew}
            >
              <Plus />
              Create first goal
            </Button>
          )}
        </div>
      ) : (
        <>
          <ul className="flex-1 divide-y rounded-md border bg-background">
            {goals.map((goal) => {
              const isSelected = goal.id === selectedGoalId;
              const parent = goal.parent_goal_id
                ? goalsById.get(goal.parent_goal_id)
                : undefined;

              return (
                <li
                  key={goal.id}
                  className={cn(
                    "flex items-start justify-between gap-3 px-3 py-2.5 transition-colors",
                    isSelected ? "bg-accent/70" : "hover:bg-accent/30",
                  )}
                >
                  <button
                    type="button"
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => onSelectGoal(goal)}
                    className="min-w-0 flex-1 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-foreground">
                        {goal.title}
                      </span>
                      <Badge variant="secondary">
                        {GOAL_CATEGORY_LABELS[goal.category]}
                      </Badge>
                      <Badge variant="outline">
                        {GOAL_PRIORITY_LABELS[goal.priority]}
                      </Badge>
                      <Badge
                        variant={goal.status === "archived" ? "muted" : "outline"}
                      >
                        {GOAL_STATUS_LABELS[goal.status]}
                      </Badge>
                    </div>
                    {goal.description ? (
                      <p className="mt-1 line-clamp-1 text-[11px] text-muted-foreground">
                        {goal.description}
                      </p>
                    ) : null}
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[10px] text-muted-foreground">
                      <span>Target: {goal.target_date ?? "None"}</span>
                      {parent ? <span>Parent: {parent.title}</span> : null}
                    </div>
                  </button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Edit ${goal.title}`}
                    onClick={() => onEditGoal(goal)}
                  >
                    <Pencil />
                  </Button>
                </li>
              );
            })}
          </ul>

          <PaginationControls
            offset={offset}
            limit={limit}
            itemCount={goals.length}
            total={total}
            onOffsetChange={onOffsetChange}
          />
        </>
      )}
    </div>
  );
}
