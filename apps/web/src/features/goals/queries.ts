import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  archiveGoal,
  createGoal,
  getGoal,
  listGoals,
  updateGoal,
} from "@/features/goals/api";
import type {
  CreateGoalInput,
  GoalListParams,
  UpdateGoalInput,
} from "@/types/goals";

export const goalKeys = {
  all: ["goals"] as const,
  lists: () => [...goalKeys.all, "list"] as const,
  list: (params: GoalListParams) => [...goalKeys.lists(), params] as const,
  details: () => [...goalKeys.all, "detail"] as const,
  detail: (goalId: string) => [...goalKeys.details(), goalId] as const,
};

export function useGoalsQuery(params: GoalListParams) {
  return useQuery({
    queryKey: goalKeys.list(params),
    queryFn: () => listGoals(params),
  });
}

export function useGoalQuery(goalId: string | null) {
  return useQuery({
    queryKey: goalKeys.detail(goalId ?? ""),
    queryFn: () => getGoal(goalId as string),
    enabled: Boolean(goalId),
  });
}

export function useCreateGoalMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateGoalInput) => createGoal(payload),
    onSuccess: (response) => {
      queryClient.setQueryData(goalKeys.detail(response.data.id), response);
      return queryClient.invalidateQueries({ queryKey: goalKeys.lists() });
    },
  });
}

export function useUpdateGoalMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      goalId,
      payload,
    }: {
      goalId: string;
      payload: UpdateGoalInput;
    }) => updateGoal(goalId, payload),
    onSuccess: (response, variables) => {
      queryClient.setQueryData(goalKeys.detail(variables.goalId), response);
      return queryClient.invalidateQueries({ queryKey: goalKeys.lists() });
    },
  });
}

export function useArchiveGoalMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (goalId: string) => archiveGoal(goalId),
    onSuccess: (response, goalId) => {
      queryClient.setQueryData(goalKeys.detail(goalId), response);
      return queryClient.invalidateQueries({ queryKey: goalKeys.lists() });
    },
  });
}
