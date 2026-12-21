import { useState } from "react";
import { Archive, CheckCircle2, Loader2, Pencil } from "lucide-react";

import { ErrorAlert } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  GOAL_CATEGORY_LABELS,
  GOAL_PRIORITY_LABELS,
  GOAL_STATUS_LABELS,
} from "@/features/goals/labels";
import { useGoalQuery } from "@/features/goals/queries";
import type { Goal } from "@/types/goals";

export interface GoalDetailPanelProps {
  goalId: string;
  goalsById: Map<string, Goal>;
  isArchiving: boolean;
  archiveError: Error | null;
  successMessage?: string | null;
  onEdit: (goal: Goal) => void;
  onArchive: (goalId: string) => Promise<boolean>;
}

function formatUtcTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function GoalDetailPanel({
  goalId,
  goalsById,
  isArchiving,
  archiveError,
  successMessage,
  onEdit,
  onArchive,
}: GoalDetailPanelProps) {
  const [confirmingArchive, setConfirmingArchive] = useState(false);
  const { data, isLoading, isError, error, refetch } = useGoalQuery(goalId);

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading goal details...</span>
      </div>
    );
  }

  if (isError) {
    return (
      <ErrorAlert
        title="Failed to load goal details"
        error={error}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  const goal = data?.data;
  if (!goal) {
    return null;
  }

  const parentGoal = goal.parent_goal_id
    ? goalsById.get(goal.parent_goal_id)
    : undefined;

  async function handleConfirmArchive() {
    if (!goal) {
      return;
    }
    const succeeded = await onArchive(goal.id);
    if (succeeded) {
      setConfirmingArchive(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="default">{GOAL_STATUS_LABELS[goal.status]}</Badge>
          <Badge variant="secondary">
            {GOAL_CATEGORY_LABELS[goal.category]}
          </Badge>
          <Badge variant="outline">{GOAL_PRIORITY_LABELS[goal.priority]}</Badge>
        </div>
        <h2 className="text-sm font-semibold leading-snug text-foreground">
          {goal.title}
        </h2>
        <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
          {goal.description ?? "No description provided."}
        </p>
      </div>

      <Separator />

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs">
        <div>
          <dt className="text-[11px] text-muted-foreground">Target Date</dt>
          <dd className="mt-0.5 font-medium">
            {goal.target_date ?? "Not set"}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Parent Goal</dt>
          <dd className="mt-0.5 truncate font-medium">
            {goal.parent_goal_id
              ? parentGoal?.title ?? goal.parent_goal_id
              : "None"}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Created</dt>
          <dd className="mt-0.5 font-medium">
            {formatUtcTimestamp(goal.created_at)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Updated</dt>
          <dd className="mt-0.5 font-medium">
            {formatUtcTimestamp(goal.updated_at)}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[11px] text-muted-foreground">ID</dt>
          <dd className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
            {goal.id}
          </dd>
        </div>
      </dl>

      <ErrorAlert error={archiveError} className="px-3 py-2" />

      {successMessage ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border border-emerald-600/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMessage}</span>
        </div>
      ) : null}

      <Separator />

      {confirmingArchive ? (
        <div className="space-y-2 rounded-md border bg-muted/40 p-2.5">
          <p className="text-xs font-medium">Archive this goal?</p>
          <p className="text-[11px] text-muted-foreground">
            Archived goals remain in history and can still be viewed under the
            Archived status filter.
          </p>
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmingArchive(false)}
              disabled={isArchiving}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleConfirmArchive}
              disabled={isArchiving}
            >
              {isArchiving ? "Archiving..." : "Confirm Archive"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onEdit(goal)}
          >
            <Pencil />
            Edit
          </Button>
          {goal.status !== "archived" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmingArchive(true)}
            >
              <Archive />
              Archive
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}
