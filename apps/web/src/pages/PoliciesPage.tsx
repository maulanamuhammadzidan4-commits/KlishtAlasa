import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Shield } from "lucide-react";

import {
  EmptyPanelState,
  PageHeader,
  WorkspacePanel,
} from "@/components/layout";
import { Button } from "@/components/ui/button";
import {
  BrowserLimitsDisclosure,
  DEFAULT_POLICIES_LIMIT,
  policyKeys,
  PolicyContractBanner,
  PolicyDetailPanel,
  PolicyForm,
  PolicyListPanel,
  PolicySummaryPanel,
  useApprovePolicyMutation,
  useCreatePolicyDraftMutation,
  useCreateProvisionalOverrideMutation,
  usePausePolicyMutation,
  usePoliciesQuery,
  usePolicyDataSource,
  useResumePolicyMutation,
  useUpdatePolicyMutation,
  type CreatePolicyDraftInput,
  type PolicyRecord,
  type PolicyStatus,
  type ProvisionalCreateOverrideInput,
  type UpdatePolicyInput,
} from "@/features/policies";
import { useDocumentTitle } from "@/hooks/use-document-title";

type RightPanelState =
  | { mode: "idle" }
  | { mode: "create" }
  | { mode: "detail"; policyId: string }
  | { mode: "edit"; policy: PolicyRecord };

export function PoliciesPage() {
  useDocumentTitle("Policy Engine");

  const queryClient = useQueryClient();
  const dataSource = usePolicyDataSource();
  const contractPending = dataSource.contractStatus === "pending";

  const [statusFilter, setStatusFilter] = useState<PolicyStatus | "">("");
  const [policyOffset, setPolicyOffset] = useState(0);
  const [panelState, setPanelState] = useState<RightPanelState>({
    mode: "idle",
  });
  const [statusFeedback, setStatusFeedback] = useState<{
    policyId: string;
    message: string;
  } | null>(null);

  const policyListParams = useMemo(
    () => ({
      ...(statusFilter ? { status: statusFilter } : {}),
      limit: DEFAULT_POLICIES_LIMIT,
      offset: policyOffset,
    }),
    [policyOffset, statusFilter],
  );

  const policiesQuery = usePoliciesQuery(policyListParams);

  const createMutation = useCreatePolicyDraftMutation();
  const updateMutation = useUpdatePolicyMutation();
  const approveMutation = useApprovePolicyMutation();
  const pauseMutation = usePausePolicyMutation();
  const resumeMutation = useResumePolicyMutation();
  const overrideMutation = useCreateProvisionalOverrideMutation();

  const policies = policiesQuery.data?.data ?? [];
  const policiesTotal = policiesQuery.data?.meta.total ?? 0;

  const isActionBusy =
    approveMutation.isPending ||
    pauseMutation.isPending ||
    resumeMutation.isPending ||
    overrideMutation.isPending;

  const actionError =
    approveMutation.error ??
    pauseMutation.error ??
    resumeMutation.error ??
    overrideMutation.error;

  const selectedPolicyId =
    panelState.mode === "detail"
      ? panelState.policyId
      : panelState.mode === "edit"
        ? panelState.policy.id
        : null;

  function resetActionMutations() {
    createMutation.reset();
    updateMutation.reset();
    approveMutation.reset();
    pauseMutation.reset();
    resumeMutation.reset();
    overrideMutation.reset();
  }

  function openCreateMode() {
    resetActionMutations();
    setStatusFeedback(null);
    setPanelState({ mode: "create" });
  }

  function openDetailMode(policy: PolicyRecord) {
    resetActionMutations();
    setStatusFeedback(null);
    setPanelState({ mode: "detail", policyId: policy.id });
  }

  function openEditMode(policy: PolicyRecord) {
    resetActionMutations();
    setStatusFeedback(null);
    setPanelState({ mode: "edit", policy });
  }

  async function handleReloadPolicy(policyId: string) {
    resetActionMutations();
    setStatusFeedback(null);
    const refreshed = await queryClient.fetchQuery({
      queryKey: policyKeys.detail(policyId),
      queryFn: () => dataSource.getPolicy(policyId),
    });
    await queryClient.invalidateQueries({ queryKey: policyKeys.lists() });
    setPanelState({ mode: "edit", policy: refreshed.data });
  }

  async function handleCreate(payload: CreatePolicyDraftInput) {
    try {
      const response = await createMutation.mutateAsync(payload);
      setStatusFeedback({
        policyId: response.data.id,
        message: "Draft policy created (not enforced until approved).",
      });
      setPanelState({ mode: "detail", policyId: response.data.id });
    } catch {
      // Exposed via createMutation.error in PolicyForm.
    }
  }

  async function handleUpdate(policyId: string, payload: UpdatePolicyInput) {
    try {
      const previousStatus =
        panelState.mode === "edit" ? panelState.policy.status : undefined;
      const response = await updateMutation.mutateAsync({ policyId, payload });
      const returnedToDraft =
        (previousStatus === "active" || previousStatus === "paused") &&
        response.data.status === "draft";
      setStatusFeedback({
        policyId: response.data.id,
        message: returnedToDraft
          ? "Rule updated. Policy returned to draft (not enforced) until re-approved."
          : "Policy updated.",
      });
      setPanelState({ mode: "detail", policyId: response.data.id });
    } catch {
      // Exposed via updateMutation.error in PolicyForm.
    }
  }

  async function runDetailAction(
    policyId: string,
    action: () => Promise<unknown>,
    message: string,
  ): Promise<boolean> {
    resetActionMutations();
    setStatusFeedback(null);
    try {
      await action();
      setStatusFeedback({ policyId, message });
      return true;
    } catch {
      return false;
    }
  }

  const rightPanelTitle =
    panelState.mode === "create"
      ? "New Draft Policy"
      : panelState.mode === "edit"
        ? "Edit Policy"
        : "Policy Detail";

  const rightPanelSubtitle =
    panelState.mode === "create"
      ? "Drafts are never enforced before approval"
      : panelState.mode === "edit"
        ? "Rule changes on active/paused policies return to draft"
        : "Inspect status, revision, approval, pause, and override";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Policy Engine"
        badge={contractPending ? "Awaiting final contract" : "Browser-only"}
        description="User-approved browser domain blocking policies"
        actions={
          <Button type="button" size="sm" onClick={openCreateMode}>
            <Plus />
            New Draft Policy
          </Button>
        }
      />

      <div className="min-h-0 flex-1 space-y-3.5 overflow-auto p-3.5">
        <PolicyContractBanner contractPending={contractPending} />

        <BrowserLimitsDisclosure />

        <PolicySummaryPanel
          policies={policies}
          total={policiesTotal}
          contractPending={contractPending}
        />

        <div className="grid min-h-0 grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
          <section aria-label="Policy workspace" className="min-h-0">
            <WorkspacePanel
              title="Restriction Policies"
              subtitle="Draft, active, and paused domain-blocking policies"
              badge={
                policiesQuery.isSuccess ? `${policiesTotal} total` : undefined
              }
              icon={<Shield className="h-3.5 w-3.5" />}
            >
              <PolicyListPanel
                policies={policies}
                total={policiesTotal}
                limit={DEFAULT_POLICIES_LIMIT}
                offset={policyOffset}
                selectedPolicyId={selectedPolicyId}
                statusFilter={statusFilter}
                contractPending={contractPending}
                isLoading={policiesQuery.isLoading}
                isFetching={policiesQuery.isFetching}
                isError={policiesQuery.isError}
                error={policiesQuery.error}
                onStatusFilterChange={(nextStatus) => {
                  setStatusFilter(nextStatus);
                  setPolicyOffset(0);
                }}
                onClearFilters={() => {
                  setStatusFilter("");
                  setPolicyOffset(0);
                }}
                onOffsetChange={setPolicyOffset}
                onSelectPolicy={openDetailMode}
                onCreateNew={openCreateMode}
                onRetry={() => {
                  void policiesQuery.refetch();
                }}
              />
            </WorkspacePanel>
          </section>

          <aside aria-label="Policy inspector" className="min-h-0">
            <WorkspacePanel
              title={rightPanelTitle}
              subtitle={rightPanelSubtitle}
              icon={<Shield className="h-3.5 w-3.5" />}
              className="h-full"
            >
              {panelState.mode === "create" ? (
                <PolicyForm
                  key="create"
                  mode="create"
                  isSubmitting={createMutation.isPending}
                  submitError={createMutation.error}
                  onCreate={handleCreate}
                  onUpdate={handleUpdate}
                  onCancel={() => setPanelState({ mode: "idle" })}
                />
              ) : panelState.mode === "edit" ? (
                <PolicyForm
                  key={`${panelState.policy.id}-${panelState.policy.revision}`}
                  mode="edit"
                  initialPolicy={panelState.policy}
                  isSubmitting={updateMutation.isPending}
                  submitError={updateMutation.error}
                  onCreate={handleCreate}
                  onUpdate={handleUpdate}
                  onReloadPolicy={handleReloadPolicy}
                  onCancel={() =>
                    setPanelState({
                      mode: "detail",
                      policyId: panelState.policy.id,
                    })
                  }
                />
              ) : panelState.mode === "detail" ? (
                <PolicyDetailPanel
                  key={panelState.policyId}
                  policyId={panelState.policyId}
                  isBusy={isActionBusy}
                  actionError={actionError}
                  successMessage={
                    statusFeedback?.policyId === panelState.policyId
                      ? statusFeedback.message
                      : null
                  }
                  onEdit={openEditMode}
                  onApprove={(policy) =>
                    runDetailAction(
                      policy.id,
                      () =>
                        approveMutation.mutateAsync({
                          policyId: policy.id,
                          payload: { revision: policy.revision },
                        }),
                      "Policy approved and offered to the browser extension.",
                    )
                  }
                  onPause={(policy) =>
                    runDetailAction(
                      policy.id,
                      () =>
                        pauseMutation.mutateAsync({
                          policyId: policy.id,
                          payload: { revision: policy.revision },
                        }),
                      "Policy paused.",
                    )
                  }
                  onResume={(policy) =>
                    runDetailAction(
                      policy.id,
                      () =>
                        resumeMutation.mutateAsync({
                          policyId: policy.id,
                          payload: { revision: policy.revision },
                        }),
                      "Policy resumed and offered to the browser extension.",
                    )
                  }
                  onCreateOverride={(
                    policy,
                    payload: ProvisionalCreateOverrideInput,
                  ) =>
                    runDetailAction(
                      policy.id,
                      () =>
                        overrideMutation.mutateAsync({
                          policyId: policy.id,
                          payload,
                        }),
                      "Temporary override requested.",
                    )
                  }
                  onClearError={resetActionMutations}
                />
              ) : (
                <EmptyPanelState
                  icon={<Shield className="h-5 w-5" />}
                  title="Select a policy to inspect"
                  description="Choose a policy to review its revision, status, approval, or pause controls — or create a new draft."
                  className="min-h-[260px]"
                />
              )}
            </WorkspacePanel>
          </aside>
        </div>
      </div>
    </div>
  );
}
