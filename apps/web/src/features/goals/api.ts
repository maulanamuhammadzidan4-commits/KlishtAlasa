import { apiRequest } from "@/lib/api-client";
import type { ApiListResponse, ApiSuccessResponse } from "@/types/api";
import type {
  CreateGoalInput,
  Goal,
  GoalListParams,
  UpdateGoalInput,
} from "@/types/goals";

export const DEFAULT_GOALS_LIMIT = 50;

function buildGoalsQueryString(params: GoalListParams): string {
  const searchParams = new URLSearchParams();
  searchParams.set("limit", String(params.limit ?? DEFAULT_GOALS_LIMIT));
  searchParams.set("offset", String(params.offset ?? 0));

  if (params.category) {
    searchParams.set("category", params.category);
  }
  if (params.status) {
    searchParams.set("status", params.status);
  }

  return searchParams.toString();
}

export async function listGoals(
  params: GoalListParams = {},
): Promise<ApiListResponse<Goal>> {
  const query = buildGoalsQueryString(params);
  return apiRequest<ApiListResponse<Goal>>(`/goals?${query}`);
}

export async function getGoal(goalId: string): Promise<ApiSuccessResponse<Goal>> {
  return apiRequest<ApiSuccessResponse<Goal>>(`/goals/${encodeURIComponent(goalId)}`);
}

export async function createGoal(
  payload: CreateGoalInput,
): Promise<ApiSuccessResponse<Goal>> {
  return apiRequest<ApiSuccessResponse<Goal>>("/goals", {
    method: "POST",
    body: payload,
  });
}

export async function updateGoal(
  goalId: string,
  payload: UpdateGoalInput,
): Promise<ApiSuccessResponse<Goal>> {
  return apiRequest<ApiSuccessResponse<Goal>>(
    `/goals/${encodeURIComponent(goalId)}`,
    {
      method: "PATCH",
      body: payload,
    },
  );
}

export async function archiveGoal(
  goalId: string,
): Promise<ApiSuccessResponse<Goal>> {
  return apiRequest<ApiSuccessResponse<Goal>>(
    `/goals/${encodeURIComponent(goalId)}/archive`,
    {
      method: "POST",
    },
  );
}
