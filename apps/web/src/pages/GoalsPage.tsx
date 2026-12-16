import { useMemo, useState } from "react";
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
  const [offset, setOffset] = useState(0);
  const [panelState, setPanelState] = useState<RightPanelState>({
    mode: "idle",
  });

  const queryParams = useMemo(
    () => ({
      limit: DEFAULT_GOALS_LIMIT,
      offset,
      ...(categoryFilter ? { category: categoryFilter } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
    }),
    [categoryFilter, offset, statusFilter],
  );

  const goalsQuery = useGoalsQuery(queryParams);
  const createGoalMutation = useCreateGoalMutation();
  const updateGoalMutation = useUpdateGoalMutation();
  const archiveGoalMutation = useArchiveGoalMutation();

  const goals = useMemo(
    () => goalsQuery.data?.data ?? [],
    [goalsQuery.data?.data],
  );
  const total = goalsQuery.data?.meta.total ?? 0;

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
    setPanelState({ mode: "create" });
  }

  function openDetailMode(goal: Goal) {
    archiveGoalMutation.reset();
    setPanelState({ mode: "detail", goalId: goal.id });
  }

  function openEditMode(goal: Goal) {
    createGoalMutation.reset();
    updateGoalMutation.reset();
    setPanelState({ mode: "edit", goal });
  }

  async function handleCreate(payload: CreateGoalInput) {
    const response = await createGoalMutation.mutateAsync(payload);
    setPanelState({ mode: "detail", goalId: response.data.id });
  }

  async function handleUpdate(goalId: string, payload: UpdateGoalInput) {
    const response = await updateGoalMutation.mutateAsync({ goalId, payload });
    setPanelState({ mode: "detail", goalId: response.data.id });
  }

  async function handleArchive(goalId: string) {
    const response = await archiveGoalMutation.mutateAsync(goalId);
    setPanelState({ mode: "detail", goalId: response.data.id });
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
        <div className="grid h-full min-h-0 grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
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
                limit={DEFAULT_GOALS_LIMIT}
                offset={offset}
                selectedGoalId={selectedGoalId}
                categoryFilter={categoryFilter}
                statusFilter={statusFilter}
                isLoading={goalsQuery.isLoading}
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
