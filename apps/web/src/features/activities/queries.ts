import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  getActivitySummary,
  listActivities,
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
