import { useState } from "react";
import { CheckCircle2, Info, Loader2, Pencil, Trash2 } from "lucide-react";

import { ErrorAlert } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  ACHIEVEMENT_CATEGORY_LABELS,
  formatAchievementTimestamp,
  formatNumberCompact,
  formatScoreRatio,
} from "@/features/achievements/labels";
import { useAchievementQuery } from "@/features/achievements/queries";
import type { Achievement } from "@/types/achievements";
import type { Goal } from "@/types/goals";

export interface AchievementDetailPanelProps {
  achievementId: string;
  goalsById: Map<string, Goal>;
  isDeleting: boolean;
  deleteError: Error | null;
  successMessage?: string | null;
  onEdit: (achievement: Achievement) => void;
  onDelete: (achievementId: string) => Promise<boolean>;
}

export function AchievementDetailPanel({
  achievementId,
  goalsById,
  isDeleting,
  deleteError,
  successMessage,
  onEdit,
  onDelete,
}: AchievementDetailPanelProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { data, isLoading, isError, error, refetch } =
    useAchievementQuery(achievementId);

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading achievement details...</span>
      </div>
    );
  }

  if (isError) {
    return (
      <ErrorAlert
        title="Failed to load achievement details"
        error={error}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  const achievement = data?.data;
  if (!achievement) {
    return null;
  }

  const linkedGoal = achievement.goal_id
    ? goalsById.get(achievement.goal_id)
    : undefined;
  const hasScore =
    achievement.score !== null && achievement.score_max !== null;
  const scoreRatio =
    hasScore && achievement.score_max! > 0
      ? achievement.score! / achievement.score_max!
      : null;

  async function handleConfirmDelete() {
    if (!achievement) {
      return;
    }
    const succeeded = await onDelete(achievement.id);
    if (succeeded) {
      setConfirmingDelete(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">
            {ACHIEVEMENT_CATEGORY_LABELS[achievement.category]}
          </Badge>
          <Badge variant="outline">Manual record</Badge>
        </div>
        <h2 className="text-sm font-semibold leading-snug text-foreground">
          {achievement.title}
        </h2>
        <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
          {achievement.description ?? "No description provided."}
        </p>
      </div>

      <Separator />

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs">
        <div>
          <dt className="text-[11px] text-muted-foreground">Quantity</dt>
          <dd className="mt-0.5 font-medium">
            {achievement.quantity !== null && achievement.unit
              ? `${formatNumberCompact(achievement.quantity)} ${achievement.unit}`
              : "Not recorded"}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Recorded Score</dt>
          <dd className="mt-0.5 font-medium">
            {hasScore
              ? `${formatNumberCompact(achievement.score!)} / ${formatNumberCompact(achievement.score_max!)}${scoreRatio !== null ? ` (${formatScoreRatio(scoreRatio)})` : ""}`
              : "Not recorded"}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Achieved At</dt>
          <dd className="mt-0.5 font-medium">
            {formatAchievementTimestamp(achievement.achieved_at)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Linked Goal</dt>
          <dd className="mt-0.5 truncate font-medium">
            {achievement.goal_id
              ? linkedGoal
                ? `${linkedGoal.title}${linkedGoal.status === "archived" ? " (Archived)" : ""}`
                : achievement.goal_id
              : "None"}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Created</dt>
          <dd className="mt-0.5 font-medium">
            {formatAchievementTimestamp(achievement.created_at)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Updated</dt>
          <dd className="mt-0.5 font-medium">
            {formatAchievementTimestamp(achievement.updated_at)}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[11px] text-muted-foreground">ID</dt>
          <dd className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
            {achievement.id}
          </dd>
        </div>
      </dl>

      <div className="flex items-start gap-2 rounded-md border bg-muted/30 px-2.5 py-2 text-[11px] text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          Manually recorded outcome. Separate from observed browser activity
          time and not proof of mastery.
        </span>
      </div>

      <ErrorAlert error={deleteError} className="px-3 py-2" />

      {successMessage ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border border-success-border bg-success-surface px-3 py-2 text-xs text-success-foreground"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMessage}</span>
        </div>
      ) : null}

      <Separator />

      {confirmingDelete ? (
        <div
          role="alertdialog"
          aria-label="Confirm permanent deletion"
          className="space-y-2 rounded-md border border-danger-border bg-danger-surface p-2.5 text-danger-foreground"
        >
          <p className="text-xs font-medium">
            Permanently delete this achievement?
          </p>
          <p className="text-[11px]">
            This action cannot be undone. Achievements have no archive state and
            will be removed permanently from history and summaries.
          </p>
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmingDelete(false)}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => void handleConfirmDelete()}
              disabled={isDeleting}
            >
              {isDeleting ? "Deleting..." : "Confirm Delete"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onEdit(achievement)}
          >
            <Pencil />
            Edit
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setConfirmingDelete(true)}
          >
            <Trash2 />
            Delete
          </Button>
        </div>
      )}
    </div>
  );
}
