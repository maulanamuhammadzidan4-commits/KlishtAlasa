import { useState } from "react";
import { Archive, AlertCircle, Loader2, Pencil } from "lucide-react";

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
  onEdit: (goal: Goal) => void;
  onArchive: (goalId: string) => Promise<void>;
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
      <div
        role="alert"
        className="space-y-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
      >
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">Failed to load goal details</p>
            <p className="mt-0.5 text-[11px]">{error.message}</p>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
          Retry
        </Button>
      </div>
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
    await onArchive(goal.id);
    setConfirmingArchive(false);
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

      {archiveError ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {archiveError.message}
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
