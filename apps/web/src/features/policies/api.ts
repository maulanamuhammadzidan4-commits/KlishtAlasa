import { apiRequest } from "@/lib/api-client";
import type { ApiListResponse, ApiSuccessResponse } from "@/types/api";
import type {
  CreatePolicyInput,
  CreatePolicyOverrideInput,
  EndPolicyOverrideInput,
  PolicyListParams,
  PolicyRecord,
  PolicyTransitionInput,
  UpdatePolicyInput,
} from "@/types/policies";

/** Matches backend default limit (`GET /api/v1/policies?status=&limit=50&offset=0`). */
export const DEFAULT_POLICIES_LIMIT = 50;

/** Matches backend max page limit (`Query(ge=1, le=100)`). */
export const MAX_POLICIES_LIMIT = 100;

function buildPolicyListQuery(params: PolicyListParams): string {
  const searchParams = new URLSearchParams();
  searchParams.set("limit", String(params.limit ?? DEFAULT_POLICIES_LIMIT));
  searchParams.set("offset", String(params.offset ?? 0));
  if (params.status) {
    searchParams.set("status", params.status);
  }
  return searchParams.toString();
}

export async function listPolicies(
  params: PolicyListParams = {},
): Promise<ApiListResponse<PolicyRecord>> {
  const query = buildPolicyListQuery(params);
  return apiRequest<ApiListResponse<PolicyRecord>>(`/policies?${query}`);
}

export async function getPolicy(
  policyId: string,
): Promise<ApiSuccessResponse<PolicyRecord>> {
  return apiRequest<ApiSuccessResponse<PolicyRecord>>(
    `/policies/${encodeURIComponent(policyId)}`,
  );
}

export async function createPolicy(
  payload: CreatePolicyInput,
): Promise<ApiSuccessResponse<PolicyRecord>> {
  return apiRequest<ApiSuccessResponse<PolicyRecord>>("/policies", {
    method: "POST",
    body: payload,
  });
}

export async function updatePolicy(
  policyId: string,
  payload: UpdatePolicyInput,
): Promise<ApiSuccessResponse<PolicyRecord>> {
  return apiRequest<ApiSuccessResponse<PolicyRecord>>(
    `/policies/${encodeURIComponent(policyId)}`,
    {
      method: "PATCH",
      body: payload,
    },
  );
}

export async function approvePolicy(
  policyId: string,
  payload: PolicyTransitionInput,
): Promise<ApiSuccessResponse<PolicyRecord>> {
  return apiRequest<ApiSuccessResponse<PolicyRecord>>(
    `/policies/${encodeURIComponent(policyId)}/approve`,
    {
      method: "POST",
      body: payload,
    },
  );
}

export async function pausePolicy(
  policyId: string,
  payload: PolicyTransitionInput,
): Promise<ApiSuccessResponse<PolicyRecord>> {
  return apiRequest<ApiSuccessResponse<PolicyRecord>>(
    `/policies/${encodeURIComponent(policyId)}/pause`,
    {
      method: "POST",
      body: payload,
    },
  );
}

export async function resumePolicy(
  policyId: string,
  payload: PolicyTransitionInput,
): Promise<ApiSuccessResponse<PolicyRecord>> {
  return apiRequest<ApiSuccessResponse<PolicyRecord>>(
    `/policies/${encodeURIComponent(policyId)}/resume`,
    {
      method: "POST",
      body: payload,
    },
  );
}

export async function createPolicyOverride(
  policyId: string,
  payload: CreatePolicyOverrideInput,
): Promise<ApiSuccessResponse<PolicyRecord>> {
  return apiRequest<ApiSuccessResponse<PolicyRecord>>(
    `/policies/${encodeURIComponent(policyId)}/overrides`,
    {
      method: "POST",
      body: payload,
    },
  );
}

export async function endPolicyOverride(
  policyId: string,
  overrideId: string,
  payload: EndPolicyOverrideInput,
): Promise<ApiSuccessResponse<PolicyRecord>> {
  return apiRequest<ApiSuccessResponse<PolicyRecord>>(
    `/policies/${encodeURIComponent(policyId)}/overrides/${encodeURIComponent(overrideId)}/end`,
    {
      method: "POST",
      body: payload,
    },
  );
}
