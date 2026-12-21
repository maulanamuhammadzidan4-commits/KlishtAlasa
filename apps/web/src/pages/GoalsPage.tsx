import { useEffect, useMemo, useState } from "react";
import { Plus, Target } from "lucide-react";

import {
  EmptyPanelState,
  PageHeader,
  WorkspacePanel,
} from "@/components/layout";
import { Button } from "@/components/ui/button";
import {
  GoalDetailPanel,
  GoalForm,
  GoalsListPanel,
  useArchiveGoalMutation,
  useCreateGoalMutation,
  useGoalsQuery,
  useUpdateGoalMutation,
} from "@/features/goals";
import { DEFAULT_GOALS_LIMIT } from "@/features/goals/api";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { clampPageOffset } from "@/lib/pagination";
import type {
  CreateGoalInput,
  Goal,
  GoalCategory,
  GoalStatus,
  UpdateGoalInput,
} from "@/types/goals";

type RightPanelState =
  | { mode: "idle" }
  | { mode: "create" }
  | { mode: "detail"; goalId: string }
  | { mode: "edit"; goal: Goal };

export function GoalsPage() {
  useDocumentTitle("Goals");

  const [categoryFilter, setCategoryFilter] = useState<GoalCategory | "">("");
  const [statusFilter, setStatusFilter] = useState<GoalStatus | "">("");
  const [limit, setLimit] = useState(DEFAULT_GOALS_LIMIT);
  const [offset, setOffset] = useState(0);
  const [panelState, setPanelState] = useState<RightPanelState>({
    mode: "idle",
  });
  const [statusFeedback, setStatusFeedback] = useState<{
    goalId: string;
    message: string;
  } | null>(null);

  const queryParams = useMemo(
    () => ({
      limit,
      offset,
      ...(categoryFilter ? { category: categoryFilter } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
    }),
    [categoryFilter, limit, offset, statusFilter],
  );

  const goalsQuery = useGoalsQuery(queryParams);
  const createGoalMutation = useCreateGoalMutation();
  const updateGoalMutation = useUpdateGoalMutation();
  const archiveGoalMutation = useArchiveGoalMutation();

  const goals = useMemo(
    () => goalsQuery.data?.data ?? [],
    [goalsQuery.data?.data],
  );
  const listMeta = goalsQuery.data?.meta;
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

  const goalsById = useMemo(
    () => new Map(goals.map((goal) => [goal.id, goal])),
    [goals],
  );

  const selectedGoalId =
    panelState.mode === "detail"
      ? panelState.goalId
      : panelState.mode === "edit"
        ? panelState.goal.id
        : null;

  function openCreateMode() {
    createGoalMutation.reset();
    updateGoalMutation.reset();
    setStatusFeedback(null);
    setPanelState({ mode: "create" });
  }

  function openDetailMode(goal: Goal) {
    archiveGoalMutation.reset();
    setStatusFeedback(null);
    setPanelState({ mode: "detail", goalId: goal.id });
  }

  function openEditMode(goal: Goal) {
    createGoalMutation.reset();
    updateGoalMutation.reset();
    setStatusFeedback(null);
    setPanelState({ mode: "edit", goal });
  }

  async function handleCreate(payload: CreateGoalInput) {
    try {
      const response = await createGoalMutation.mutateAsync(payload);
      setStatusFeedback({
        goalId: response.data.id,
        message: "Goal created.",
      });
      setPanelState({ mode: "detail", goalId: response.data.id });
    } catch {
      // Error state is exposed via createGoalMutation.error and shown in GoalForm.
    }
  }

  async function handleUpdate(goalId: string, payload: UpdateGoalInput) {
    try {
      const response = await updateGoalMutation.mutateAsync({ goalId, payload });
      setStatusFeedback({
        goalId: response.data.id,
        message: "Goal updated.",
      });
      setPanelState({ mode: "detail", goalId: response.data.id });
    } catch {
      // Error state is exposed via updateGoalMutation.error and shown in GoalForm.
    }
  }

  async function handleArchive(goalId: string): Promise<boolean> {
    try {
      const response = await archiveGoalMutation.mutateAsync(goalId);
      setStatusFeedback({
        goalId: response.data.id,
        message: "Goal archived.",
      });
      setPanelState({ mode: "detail", goalId: response.data.id });
      return true;
    } catch {
      // Error state is exposed via archiveGoalMutation.error and shown in GoalDetailPanel.
      return false;
    }
  }

  const rightPanelTitle =
    panelState.mode === "create"
      ? "New Goal"
      : panelState.mode === "edit"
        ? "Edit Goal"
        : "Goal Detail";

  const rightPanelSubtitle =
    panelState.mode === "create"
      ? "Create a new study or discipline target"
      : panelState.mode === "edit"
        ? "Update goal properties or status"
        : "Selected goal specification";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Goals"
        badge={goalsQuery.isSuccess ? `${total} total` : undefined}
        description="Define and track MEXT Senshu preparation goals"
        actions={
          <Button type="button" size="sm" onClick={openCreateMode}>
            <Plus />
            New Goal
          </Button>
        }
      />

      <div className="min-h-0 flex-1 overflow-auto p-3.5">
        <div className="grid min-h-0 grid-cols-1 gap-3.5 lg:h-full lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
          <section aria-label="Goals list" className="min-h-0">
            <WorkspacePanel
              title="Goal List"
              subtitle="Filterable study & discipline goals"
              icon={<Target className="h-3.5 w-3.5" />}
              className="h-full"
            >
              <GoalsListPanel
                goals={goals}
                goalsById={goalsById}
                total={total}
                limit={limit}
                offset={offset}
                selectedGoalId={selectedGoalId}
                categoryFilter={categoryFilter}
                statusFilter={statusFilter}
                isLoading={goalsQuery.isLoading || isCorrectingOffset}
                isFetching={goalsQuery.isFetching}
                isError={goalsQuery.isError}
                error={goalsQuery.error}
                onCategoryFilterChange={(nextCategory) => {
                  setCategoryFilter(nextCategory);
                  setOffset(0);
                }}
                onStatusFilterChange={(nextStatus) => {
                  setStatusFilter(nextStatus);
                  setOffset(0);
                }}
                onClearFilters={() => {
                  setCategoryFilter("");
                  setStatusFilter("");
                  setOffset(0);
                }}
                onLimitChange={(nextLimit) => {
                  setLimit(nextLimit);
                  setOffset(0);
                }}
                onOffsetChange={setOffset}
                onSelectGoal={openDetailMode}
                onEditGoal={openEditMode}
                onCreateNew={openCreateMode}
                onRetry={() => {
                  void goalsQuery.refetch();
                }}
              />
            </WorkspacePanel>
          </section>

          <aside aria-label="Goal inspector" className="min-h-0">
            <WorkspacePanel
              title={rightPanelTitle}
              subtitle={rightPanelSubtitle}
              icon={<Target className="h-3.5 w-3.5" />}
              className="h-full"
            >
              {panelState.mode === "create" ? (
                <GoalForm
                  key="create"
                  mode="create"
                  existingGoals={goals}
                  isSubmitting={createGoalMutation.isPending}
                  submitError={createGoalMutation.error}
                  onCreate={handleCreate}
                  onUpdate={handleUpdate}
                  onCancel={() => setPanelState({ mode: "idle" })}
                />
              ) : panelState.mode === "edit" ? (
                <GoalForm
                  key={panelState.goal.id}
                  mode="edit"
                  initialGoal={panelState.goal}
                  existingGoals={goals}
                  isSubmitting={updateGoalMutation.isPending}
                  submitError={updateGoalMutation.error}
                  onCreate={handleCreate}
                  onUpdate={handleUpdate}
                  onCancel={() =>
                    setPanelState({
                      mode: "detail",
                      goalId: panelState.goal.id,
                    })
                  }
                />
              ) : panelState.mode === "detail" ? (
                <GoalDetailPanel
                  key={panelState.goalId}
                  goalId={panelState.goalId}
                  goalsById={goalsById}
                  isArchiving={archiveGoalMutation.isPending}
                  archiveError={archiveGoalMutation.error}
                  successMessage={
                    statusFeedback?.goalId === panelState.goalId
                      ? statusFeedback.message
                      : null
                  }
                  onEdit={openEditMode}
                  onArchive={handleArchive}
                />
              ) : (
                <EmptyPanelState
                  icon={<Target className="h-5 w-5" />}
                  title="Select a goal to inspect"
                  description="Choose any goal from the list to view full details, edit fields, or archive it — or create a new goal."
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
