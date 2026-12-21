import { apiRequest } from "@/lib/api-client";
import type { ApiListResponse, ApiSuccessResponse } from "@/types/api";
import type {
  ActivityListParams,
  ActivityRecord,
  ActivitySummary,
  ActivitySummaryParams,
  DomainOverrideRemoved,
  UpdateActivityClassificationInput,
} from "@/types/activities";

export const DEFAULT_ACTIVITIES_LIMIT = 50;
export const MAX_ACTIVITIES_LIMIT = 100;
export const DEFAULT_SUMMARY_DOMAIN_LIMIT = 20;

function buildActivitiesQueryString(params: ActivityListParams): string {
  const searchParams = new URLSearchParams();

  if (params.start_at) {
    searchParams.set("start_at", params.start_at);
  }
  if (params.end_at) {
    searchParams.set("end_at", params.end_at);
  }
  if (params.category) {
    searchParams.set("category", params.category);
  }
  const trimmedDomain = params.domain?.trim();
  if (trimmedDomain) {
    searchParams.set("domain", trimmedDomain);
  }

  searchParams.set("limit", String(params.limit ?? DEFAULT_ACTIVITIES_LIMIT));
  searchParams.set("offset", String(params.offset ?? 0));

  return searchParams.toString();
}

function buildSummaryQueryString(params: ActivitySummaryParams): string {
  const searchParams = new URLSearchParams();
  searchParams.set("start_at", params.start_at);
  searchParams.set("end_at", params.end_at);
  searchParams.set(
    "domain_limit",
    String(params.domain_limit ?? DEFAULT_SUMMARY_DOMAIN_LIMIT),
  );
  return searchParams.toString();
}

export async function listActivities(
  params: ActivityListParams = {},
): Promise<ApiListResponse<ActivityRecord>> {
  const query = buildActivitiesQueryString(params);
  return apiRequest<ApiListResponse<ActivityRecord>>(`/activities?${query}`);
}

export async function getActivitySummary(
  params: ActivitySummaryParams,
): Promise<ApiSuccessResponse<ActivitySummary>> {
  const query = buildSummaryQueryString(params);
  return apiRequest<ApiSuccessResponse<ActivitySummary>>(
    `/activities/summary?${query}`,
  );
}

export async function updateActivityClassification(
  activityId: string,
  payload: UpdateActivityClassificationInput,
): Promise<ApiSuccessResponse<ActivityRecord>> {
  return apiRequest<ApiSuccessResponse<ActivityRecord>>(
    `/activities/${encodeURIComponent(activityId)}/classification`,
    {
      method: "PATCH",
      body: payload,
    },
  );
}

/**
 * Remove the persistent classification of a whole domain. The domain's stored activities fall back to
 * the deterministic rule result (or Unclassified); future events do the same.
 */
export async function removeDomainClassificationOverride(
  domain: string,
): Promise<ApiSuccessResponse<DomainOverrideRemoved>> {
  return apiRequest<ApiSuccessResponse<DomainOverrideRemoved>>(
    `/domain-classification-overrides/${encodeURIComponent(domain)}`,
    { method: "DELETE" },
  );
}
