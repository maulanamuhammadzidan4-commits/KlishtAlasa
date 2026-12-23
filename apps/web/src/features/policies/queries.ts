import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  approvePolicy,
  createPolicy,
  createPolicyOverride,
  endPolicyOverride,
  getPolicy,
  listPolicies,
  MAX_POLICIES_LIMIT,
  pausePolicy,
  resumePolicy,
  updatePolicy,
} from "@/features/policies/api";
import type {
  CreatePolicyInput,
  CreatePolicyOverrideInput,
  EndPolicyOverrideInput,
  PolicyListParams,
  PolicyTransitionInput,
  UpdatePolicyInput,
} from "@/types/policies";

export const policyKeys = {
  all: ["policies"] as const,
  lists: () => [...policyKeys.all, "list"] as const,
  list: (params: PolicyListParams) => [...policyKeys.lists(), params] as const,
  activeOverlap: () =>
    [
      ...policyKeys.lists(),
      { status: "active" as const, limit: MAX_POLICIES_LIMIT, offset: 0 },
    ] as const,
  details: () => [...policyKeys.all, "detail"] as const,
  detail: (policyId: string) => [...policyKeys.details(), policyId] as const,
};

export function usePoliciesQuery(params: PolicyListParams, enabled = true) {
  return useQuery({
    queryKey: policyKeys.list(params),
    queryFn: () => listPolicies(params),
    enabled,
  });
}

export function useActivePoliciesForOverlapQuery(enabled = true) {
  return useQuery({
    queryKey: policyKeys.activeOverlap(),
    queryFn: () =>
      listPolicies({ status: "active", limit: MAX_POLICIES_LIMIT, offset: 0 }),
    enabled,
  });
}

export function usePolicyQuery(policyId: string | null) {
  return useQuery({
    queryKey: policyKeys.detail(policyId ?? ""),
    queryFn: () => getPolicy(policyId as string),
    enabled: Boolean(policyId),
    retry: false,
  });
}

export function useCreatePolicyMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreatePolicyInput) => createPolicy(payload),
    onSuccess: (response) => {
      queryClient.setQueryData(policyKeys.detail(response.data.id), response);
      return queryClient.invalidateQueries({ queryKey: policyKeys.lists() });
    },
  });
}

export function useUpdatePolicyMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      policyId,
      payload,
    }: {
      policyId: string;
      payload: UpdatePolicyInput;
    }) => updatePolicy(policyId, payload),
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
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      policyId,
      payload,
    }: {
      policyId: string;
      payload: PolicyTransitionInput;
    }) => approvePolicy(policyId, payload),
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
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      policyId,
      payload,
    }: {
      policyId: string;
      payload: PolicyTransitionInput;
    }) => pausePolicy(policyId, payload),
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
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      policyId,
      payload,
    }: {
      policyId: string;
      payload: PolicyTransitionInput;
    }) => resumePolicy(policyId, payload),
    onSuccess: (response, variables) => {
      queryClient.setQueryData(
        policyKeys.detail(variables.policyId),
        response,
      );
      return queryClient.invalidateQueries({ queryKey: policyKeys.lists() });
    },
  });
}

export function useCreatePolicyOverrideMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      policyId,
      payload,
    }: {
      policyId: string;
      payload: CreatePolicyOverrideInput;
    }) => createPolicyOverride(policyId, payload),
    onSuccess: (response, variables) => {
      queryClient.setQueryData(
        policyKeys.detail(variables.policyId),
        response,
      );
      return queryClient.invalidateQueries({ queryKey: policyKeys.lists() });
    },
  });
}

export function useEndPolicyOverrideMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      policyId,
      overrideId,
      payload,
    }: {
      policyId: string;
      overrideId: string;
      payload: EndPolicyOverrideInput;
    }) => endPolicyOverride(policyId, overrideId, payload),
    onSuccess: (response, variables) => {
      queryClient.setQueryData(
        policyKeys.detail(variables.policyId),
        response,
      );
      return queryClient.invalidateQueries({ queryKey: policyKeys.lists() });
    },
  });
}
