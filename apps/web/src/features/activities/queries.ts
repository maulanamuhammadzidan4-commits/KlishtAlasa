import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  MAX_ACTIVITIES_LIMIT,
  getActivitySummary,
  listActivities,
  removeDomainClassificationOverride,
  updateActivityClassification,
} from "@/features/activities/api";
import type {
  ActivityListParams,
  ActivitySummaryParams,
  UpdateActivityClassificationInput,
} from "@/types/activities";

export const activityKeys = {
  all: ["activities"] as const,
  lists: () => [...activityKeys.all, "list"] as const,
  list: (params: ActivityListParams) => [...activityKeys.lists(), params] as const,
  summaries: () => [...activityKeys.all, "summary"] as const,
  summary: (params: ActivitySummaryParams) =>
    [...activityKeys.summaries(), params] as const,
};

export function useActivitiesQuery(
  params: ActivityListParams,
  enabled = true,
) {
  return useQuery({
    queryKey: activityKeys.list(params),
    queryFn: () => listActivities(params),
    enabled,
  });
}

export function useActivitySummaryQuery(
  params: ActivitySummaryParams,
  enabled = true,
) {
  return useQuery({
    queryKey: activityKeys.summary(params),
    queryFn: () => getActivitySummary(params),
    enabled: Boolean(params.start_at && params.end_at) && enabled,
  });
}

export function useUpdateActivityClassificationMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      activityId,
      payload,
    }: {
      activityId: string;
      payload: UpdateActivityClassificationInput;
    }) => updateActivityClassification(activityId, payload),
    onSuccess: () => {
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: activityKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: activityKeys.summaries() }),
      ]);
    },
  });
}

/**
 * Reset the classification of an activity's whole domain, then re-read the domain so the caller gets the
 * selected activity's new effective classification. `activity` is null if it is not among the domain's
 * most recent MAX_ACTIVITIES_LIMIT events (the caller then deselects instead of showing stale data).
 */
export function useRemoveDomainOverrideMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      domain,
      activityId,
    }: {
      domain: string;
      activityId: string;
    }) => {
      const removed = await removeDomainClassificationOverride(domain);
      const refreshed = await listActivities({
        domain,
        limit: MAX_ACTIVITIES_LIMIT,
      });
      return {
        removed: removed.data,
        activity: refreshed.data.find((item) => item.id === activityId) ?? null,
      };
    },
    onSuccess: () => {
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: activityKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: activityKeys.summaries() }),
      ]);
    },
  });
}
