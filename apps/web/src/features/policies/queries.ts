import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { usePolicyDataSource } from "@/features/policies/data-source-context";
import type {
  AuditListParams,
  CreatePolicyDraftInput,
  CreatePolicyOverrideInput,
  PolicyListParams,
  UpdatePolicyDraftInput,
} from "@/features/policies/provisional-contract";

export const DEFAULT_POLICIES_LIMIT = 20;
export const DEFAULT_AUDIT_LIMIT = 20;

export const policyKeys = {
  all: ["policies"] as const,
  lists: () => [...policyKeys.all, "list"] as const,
  list: (params: PolicyListParams) => [...policyKeys.lists(), params] as const,
  details: () => [...policyKeys.all, "detail"] as const,
  detail: (policyId: string) => [...policyKeys.details(), policyId] as const,
  summary: () => [...policyKeys.all, "summary"] as const,
  auditLists: () => [...policyKeys.all, "audit"] as const,
  auditList: (params: AuditListParams) =>
    [...policyKeys.auditLists(), params] as const,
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

export function usePolicySummaryQuery() {
  const dataSource = usePolicyDataSource();
  return useQuery({
    queryKey: policyKeys.summary(),
    queryFn: () => dataSource.getSummary(),
  });
}

export function usePolicyAuditEventsQuery(
  params: AuditListParams,
  enabled = true,
) {
  const dataSource = usePolicyDataSource();
  return useQuery({
    queryKey: policyKeys.auditList(params),
    queryFn: () => dataSource.listAuditEvents(params),
    enabled,
  });
}

export function useEvaluateDomainMutation() {
  const dataSource = usePolicyDataSource();
  return useMutation({
    mutationFn: (domain: string) => dataSource.evaluateDomain(domain),
  });
}

function usePolicyRefreshHelper() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: policyKeys.lists() }),
      queryClient.invalidateQueries({ queryKey: policyKeys.summary() }),
      queryClient.invalidateQueries({ queryKey: policyKeys.auditLists() }),
    ]);
}

export function useCreatePolicyDraftMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();
  const refresh = usePolicyRefreshHelper();

  return useMutation({
    mutationFn: (payload: CreatePolicyDraftInput) =>
      dataSource.createPolicyDraft(payload),
    onSuccess: (response) => {
      queryClient.setQueryData(policyKeys.detail(response.data.id), response);
      return refresh();
    },
  });
}

export function useUpdatePolicyDraftMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();
  const refresh = usePolicyRefreshHelper();

  return useMutation({
    mutationFn: ({
      policyId,
      payload,
    }: {
      policyId: string;
      payload: UpdatePolicyDraftInput;
    }) => dataSource.updatePolicyDraft(policyId, payload),
    onSuccess: (response, variables) => {
      queryClient.setQueryData(
        policyKeys.detail(variables.policyId),
        response,
      );
      return refresh();
    },
  });
}

export function useApprovePolicyMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();
  const refresh = usePolicyRefreshHelper();

  return useMutation({
    mutationFn: (policyId: string) => dataSource.approvePolicy(policyId),
    onSuccess: (response, policyId) => {
      queryClient.setQueryData(policyKeys.detail(policyId), response);
      return refresh();
    },
  });
}

export function usePausePolicyMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();
  const refresh = usePolicyRefreshHelper();

  return useMutation({
    mutationFn: (policyId: string) => dataSource.pausePolicy(policyId),
    onSuccess: (response, policyId) => {
      queryClient.setQueryData(policyKeys.detail(policyId), response);
      return refresh();
    },
  });
}

export function useResumePolicyMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();
  const refresh = usePolicyRefreshHelper();

  return useMutation({
    mutationFn: (policyId: string) => dataSource.resumePolicy(policyId),
    onSuccess: (response, policyId) => {
      queryClient.setQueryData(policyKeys.detail(policyId), response);
      return refresh();
    },
  });
}

export function useCreateOverrideMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();
  const refresh = usePolicyRefreshHelper();

  return useMutation({
    mutationFn: ({
      policyId,
      payload,
    }: {
      policyId: string;
      payload: CreatePolicyOverrideInput;
    }) => dataSource.createOverride(policyId, payload),
    onSuccess: (response, variables) => {
      queryClient.setQueryData(
        policyKeys.detail(variables.policyId),
        response,
      );
      return refresh();
    },
  });
}

export function useEndOverrideMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();
  const refresh = usePolicyRefreshHelper();

  return useMutation({
    mutationFn: (policyId: string) => dataSource.endOverride(policyId),
    onSuccess: (response, policyId) => {
      queryClient.setQueryData(policyKeys.detail(policyId), response);
      return refresh();
    },
  });
}

export function useArchivePolicyMutation() {
  const dataSource = usePolicyDataSource();
  const queryClient = useQueryClient();
  const refresh = usePolicyRefreshHelper();

  return useMutation({
    mutationFn: (policyId: string) => dataSource.archivePolicy(policyId),
    onSuccess: (response, policyId) => {
      queryClient.setQueryData(policyKeys.detail(policyId), response);
      return refresh();
    },
  });
}
