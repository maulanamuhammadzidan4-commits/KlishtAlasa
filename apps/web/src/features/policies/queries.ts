import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { usePolicyDataSource } from "@/features/policies/data-source-context";
import type {
  CreatePolicyDraftInput,
  PolicyListParams,
  PolicyTransitionInput,
  ProvisionalCreateOverrideInput,
  UpdatePolicyInput,
} from "@/features/policies/provisional-contract";

/** Matches backend v1 default limit (`GET /api/v1/policies?status=&limit=50&offset=0`). */
export const DEFAULT_POLICIES_LIMIT = 50;

export const policyKeys = {
  all: ["policies"] as const,
  lists: () => [...policyKeys.all, "list"] as const,
  list: (params: PolicyListParams) => [...policyKeys.lists(), params] as const,
  details: () => [...policyKeys.all, "detail"] as const,
  detail: (policyId: string) => [...policyKeys.details(), policyId] as const,
};

export function usePoliciesQuery(params: PolicyListParams, enabled = true) {
  const dataSource = usePolicyDataSource();
  return useQuery({
    queryKey: policyKeys.list(params),
    queryFn: () => dataSource.listPolicies(params),
    enabled,
  });
}

export function usePolicyQuery(policyId: string | null) {
  const dataSource = usePolicyDataSource();
  return useQuery({
    queryKey: policyKeys.detail(policyId ?? ""),
    queryFn: () => dataSource.getPolicy(policyId as string),
    enabled: Boolean(policyId),
    retry: false,
  });
}

export function useCreatePolicyDraftMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreatePolicyDraftInput) =>
      dataSource.createPolicyDraft(payload),
    onSuccess: (response) => {
      queryClient.setQueryData(policyKeys.detail(response.data.id), response);
      return queryClient.invalidateQueries({ queryKey: policyKeys.lists() });
    },
  });
}

export function useUpdatePolicyMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      policyId,
      payload,
    }: {
      policyId: string;
      payload: UpdatePolicyInput;
    }) => dataSource.updatePolicy(policyId, payload),
    onSuccess: (response, variables) => {
      queryClient.setQueryData(
        policyKeys.detail(variables.policyId),
        response,
      );
      return queryClient.invalidateQueries({ queryKey: policyKeys.lists() });
    },
  });
}

export function useApprovePolicyMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      policyId,
      payload,
    }: {
      policyId: string;
      payload: PolicyTransitionInput;
    }) => dataSource.approvePolicy(policyId, payload),
    onSuccess: (response, variables) => {
      queryClient.setQueryData(
        policyKeys.detail(variables.policyId),
        response,
      );
      return queryClient.invalidateQueries({ queryKey: policyKeys.lists() });
    },
  });
}

export function usePausePolicyMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      policyId,
      payload,
    }: {
      policyId: string;
      payload: PolicyTransitionInput;
    }) => dataSource.pausePolicy(policyId, payload),
    onSuccess: (response, variables) => {
      queryClient.setQueryData(
        policyKeys.detail(variables.policyId),
        response,
      );
      return queryClient.invalidateQueries({ queryKey: policyKeys.lists() });
    },
  });
}

export function useResumePolicyMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      policyId,
      payload,
    }: {
      policyId: string;
      payload: PolicyTransitionInput;
    }) => dataSource.resumePolicy(policyId, payload),
    onSuccess: (response, variables) => {
      queryClient.setQueryData(
        policyKeys.detail(variables.policyId),
        response,
      );
      return queryClient.invalidateQueries({ queryKey: policyKeys.lists() });
    },
  });
}

export function useCreateProvisionalOverrideMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      policyId,
      payload,
    }: {
      policyId: string;
      payload: ProvisionalCreateOverrideInput;
    }) => dataSource.createProvisionalOverride(policyId, payload),
    onSuccess: (response, variables) => {
      queryClient.setQueryData(
        policyKeys.detail(variables.policyId),
        response,
      );
      return queryClient.invalidateQueries({ queryKey: policyKeys.lists() });
    },
  });
}
