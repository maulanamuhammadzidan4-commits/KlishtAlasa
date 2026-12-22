import { apiRequest } from "@/lib/api-client";
import type {
  Achievement,
  AchievementListParams,
  AchievementSummary,
  AchievementSummaryParams,
  CreateAchievementInput,
  UpdateAchievementInput,
} from "@/types/achievements";
import type { ApiListResponse, ApiSuccessResponse } from "@/types/api";

export const DEFAULT_ACHIEVEMENTS_LIMIT = 50;

function buildAchievementsListQuery(params: AchievementListParams): string {
  const searchParams = new URLSearchParams();
  searchParams.set("limit", String(params.limit ?? DEFAULT_ACHIEVEMENTS_LIMIT));
  searchParams.set("offset", String(params.offset ?? 0));

  if (params.category) {
    searchParams.set("category", params.category);
  }
  if (params.goal_id) {
    searchParams.set("goal_id", params.goal_id);
  }
  if (params.start_at) {
    searchParams.set("start_at", params.start_at);
  }
  if (params.end_at) {
    searchParams.set("end_at", params.end_at);
  }

  return searchParams.toString();
}

function buildSummaryQuery(params: AchievementSummaryParams): string {
  const searchParams = new URLSearchParams();
  searchParams.set("start_at", params.start_at);
  searchParams.set("end_at", params.end_at);

  if (params.category) {
    searchParams.set("category", params.category);
  }
  if (params.goal_id) {
    searchParams.set("goal_id", params.goal_id);
  }
  if (params.bucket) {
    searchParams.set("bucket", params.bucket);
  }
  if (params.timezone) {
    searchParams.set("timezone", params.timezone);
  }

  return searchParams.toString();
}

export async function listAchievements(
  params: AchievementListParams = {},
): Promise<ApiListResponse<Achievement>> {
  const query = buildAchievementsListQuery(params);
  return apiRequest<ApiListResponse<Achievement>>(`/achievements?${query}`);
}

export async function getAchievement(
  achievementId: string,
): Promise<ApiSuccessResponse<Achievement>> {
  return apiRequest<ApiSuccessResponse<Achievement>>(
    `/achievements/${encodeURIComponent(achievementId)}`,
  );
}

export async function getAchievementSummary(
  params: AchievementSummaryParams,
): Promise<ApiSuccessResponse<AchievementSummary>> {
  const query = buildSummaryQuery(params);
  return apiRequest<ApiSuccessResponse<AchievementSummary>>(
    `/achievements/summary?${query}`,
  );
}

export async function createAchievement(
  payload: CreateAchievementInput,
): Promise<ApiSuccessResponse<Achievement>> {
  return apiRequest<ApiSuccessResponse<Achievement>>("/achievements", {
    method: "POST",
    body: payload,
  });
}

export async function updateAchievement(
  achievementId: string,
  payload: UpdateAchievementInput,
): Promise<ApiSuccessResponse<Achievement>> {
  return apiRequest<ApiSuccessResponse<Achievement>>(
    `/achievements/${encodeURIComponent(achievementId)}`,
    {
      method: "PATCH",
      body: payload,
    },
  );
}

export async function deleteAchievement(achievementId: string): Promise<void> {
  await apiRequest<void>(
    `/achievements/${encodeURIComponent(achievementId)}`,
    {
      method: "DELETE",
    },
  );
}
