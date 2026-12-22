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
import { ApiClientError } from "@/lib/api-client";

const deletedAchievementIds = new Set<string>();
const MAX_DELETED_ACHIEVEMENT_IDS = 1000;

function rememberDeletedAchievement(achievementId: string): void {
  deletedAchievementIds.add(achievementId);
  if (deletedAchievementIds.size > MAX_DELETED_ACHIEVEMENT_IDS) {
    const oldestId = deletedAchievementIds.values().next().value;
    if (oldestId) {
      deletedAchievementIds.delete(oldestId);
    }
  }
}

function forgetDeletedAchievement(achievementId: string): void {
  deletedAchievementIds.delete(achievementId);
}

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
    queryFn: () => {
      if (achievementId && deletedAchievementIds.has(achievementId)) {
        throw new ApiClientError(404, {
          code: "NOT_FOUND",
          message: "Achievement not found.",
        });
      }
      return getAchievement(achievementId as string);
    },
    enabled: Boolean(achievementId),
    retry: false,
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
      forgetDeletedAchievement(response.data.id);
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
      forgetDeletedAchievement(variables.achievementId);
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
    onSuccess: async (_data, achievementId) => {
      rememberDeletedAchievement(achievementId);
      await queryClient.cancelQueries({
        queryKey: achievementKeys.detail(achievementId),
      });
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
