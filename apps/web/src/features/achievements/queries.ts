import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createAchievement,
  deleteAchievement,
  getAchievement,
  getAchievementSummary,
  listAchievements,
  updateAchievement,
} from "@/features/achievements/api";
import type {
  AchievementListParams,
  AchievementSummaryParams,
  CreateAchievementInput,
  UpdateAchievementInput,
} from "@/types/achievements";

export const achievementKeys = {
  all: ["achievements"] as const,
  lists: () => [...achievementKeys.all, "list"] as const,
  list: (params: AchievementListParams) =>
    [...achievementKeys.lists(), params] as const,
  details: () => [...achievementKeys.all, "detail"] as const,
  detail: (achievementId: string) =>
    [...achievementKeys.details(), achievementId] as const,
  summaries: () => [...achievementKeys.all, "summary"] as const,
  summary: (params: AchievementSummaryParams) =>
    [...achievementKeys.summaries(), params] as const,
};

export function useAchievementsQuery(
  params: AchievementListParams,
  enabled = true,
) {
  return useQuery({
    queryKey: achievementKeys.list(params),
    queryFn: () => listAchievements(params),
    enabled,
  });
}

export function useAchievementQuery(achievementId: string | null) {
  return useQuery({
    queryKey: achievementKeys.detail(achievementId ?? ""),
    queryFn: () => getAchievement(achievementId as string),
    enabled: Boolean(achievementId),
  });
}

export function useAchievementSummaryQuery(
  params: AchievementSummaryParams,
  enabled = true,
) {
  return useQuery({
    queryKey: achievementKeys.summary(params),
    queryFn: () => getAchievementSummary(params),
    enabled,
  });
}

export function useCreateAchievementMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateAchievementInput) => createAchievement(payload),
    onSuccess: (response) => {
      queryClient.setQueryData(
        achievementKeys.detail(response.data.id),
        response,
      );
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: achievementKeys.lists() }),
        queryClient.invalidateQueries({
          queryKey: achievementKeys.summaries(),
        }),
      ]);
    },
  });
}

export function useUpdateAchievementMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      achievementId,
      payload,
    }: {
      achievementId: string;
      payload: UpdateAchievementInput;
    }) => updateAchievement(achievementId, payload),
    onSuccess: (response, variables) => {
      queryClient.setQueryData(
        achievementKeys.detail(variables.achievementId),
        response,
      );
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: achievementKeys.lists() }),
        queryClient.invalidateQueries({
          queryKey: achievementKeys.summaries(),
        }),
      ]);
    },
  });
}

export function useDeleteAchievementMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (achievementId: string) => deleteAchievement(achievementId),
    onSuccess: (_data, achievementId) => {
      queryClient.removeQueries({
        queryKey: achievementKeys.detail(achievementId),
      });
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: achievementKeys.lists() }),
        queryClient.invalidateQueries({
          queryKey: achievementKeys.summaries(),
        }),
      ]);
    },
  });
}
