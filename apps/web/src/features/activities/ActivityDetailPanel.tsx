import { useState, type FormEvent } from "react";
import { CheckCircle2, Info } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  ACTIVITY_CATEGORY_LABELS,
  ACTIVITY_SOURCE_LABELS,
  CLASSIFICATION_SOURCE_LABELS,
} from "@/features/activities/labels";
import {
  formatLocalTimestamp,
  formatObservedDuration,
} from "@/features/activities/period";
import { ApiClientError } from "@/lib/api-client";
import {
  ACTIVITY_CATEGORIES,
  type ActivityCategory,
  type ActivityRecord,
} from "@/types/activities";

export interface ActivityDetailPanelProps {
  activity: ActivityRecord;
  isUpdating: boolean;
  updateError: Error | null;
  lastUpdatedCategory: ActivityCategory | null;
  onUpdateClassification: (
    activityId: string,
    category: ActivityCategory,
  ) => Promise<void>;
}

export function ActivityDetailPanel({
  activity,
  isUpdating,
  updateError,
  lastUpdatedCategory,
  onUpdateClassification,
}: ActivityDetailPanelProps) {
  const [selectedCategory, setSelectedCategory] = useState<ActivityCategory>(
    activity.category,
  );
  const [prevSyncedCategory, setPrevSyncedCategory] =
    useState<ActivityCategory>(activity.category);

  if (activity.category !== prevSyncedCategory) {
    setPrevSyncedCategory(activity.category);
    setSelectedCategory(activity.category);
  }

  const isUnchanged = selectedCategory === activity.category;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isUpdating || isUnchanged) {
      return;
    }
    await onUpdateClassification(activity.id, selectedCategory);
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="default">
            {ACTIVITY_CATEGORY_LABELS[activity.category]}
          </Badge>
          <Badge variant="outline">
            Classification source:{" "}
            {CLASSIFICATION_SOURCE_LABELS[activity.classification_source]}
          </Badge>
        </div>
        <h2 className="break-all font-mono text-sm font-semibold text-foreground">
          {activity.domain}
        </h2>
        <p className="text-xs text-muted-foreground">
          Observed browser foreground interval:{" "}
          <span className="font-medium text-foreground">
            {formatObservedDuration(activity.duration_seconds)}
          </span>{" "}
          ({activity.duration_seconds}s)
        </p>
      </div>

      <Separator />

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs">
        <div>
          <dt className="text-[11px] text-muted-foreground">Started At</dt>
          <dd className="mt-0.5 font-medium">
            {formatLocalTimestamp(activity.started_at)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Ended At</dt>
          <dd className="mt-0.5 font-medium">
            {formatLocalTimestamp(activity.ended_at)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Browser</dt>
          <dd className="mt-0.5 font-medium">{activity.browser}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Source</dt>
          <dd className="mt-0.5 font-medium">
            {ACTIVITY_SOURCE_LABELS[activity.source]}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">Recorded At</dt>
          <dd className="mt-0.5 font-medium">
            {formatLocalTimestamp(activity.created_at)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] text-muted-foreground">
            Classification Source
          </dt>
          <dd className="mt-0.5 font-medium">
            {CLASSIFICATION_SOURCE_LABELS[activity.classification_source]}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[11px] text-muted-foreground">Activity ID</dt>
          <dd className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
            {activity.id}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[11px] text-muted-foreground">Event ID</dt>
          <dd className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
            {activity.event_id}
          </dd>
        </div>
      </dl>

      <Separator />

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="activity-category-select">
            Correct Category Manually
          </Label>
          <Select
            id="activity-category-select"
            name="category"
            value={selectedCategory}
            onChange={(e) =>
              setSelectedCategory(e.target.value as ActivityCategory)
            }
            disabled={isUpdating}
          >
            {ACTIVITY_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {ACTIVITY_CATEGORY_LABELS[category]}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Manual correction updates only this event and sets classification
            source to User.
          </span>
        </div>

        {updateError ? (
          <div
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            <p className="font-medium">{updateError.message}</p>
            {updateError instanceof ApiClientError &&
            updateError.details?.length ? (
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
                {updateError.details.map((detail, index) => (
                  <li key={`${detail.field}-${index}`}>
                    {detail.field}: {detail.issue}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {lastUpdatedCategory ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-md border border-emerald-600/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Classification saved as{" "}
              <strong>{ACTIVITY_CATEGORY_LABELS[lastUpdatedCategory]}</strong>{" "}
              (source: User).
            </span>
          </div>
        ) : null}

        <div className="flex justify-end">
          <Button
            type="submit"
            size="sm"
            disabled={isUpdating || isUnchanged}
          >
            {isUpdating ? "Saving..." : "Save Classification"}
          </Button>
        </div>
      </form>
    </div>
  );
}
