import { useMemo, useState } from "react";
import { History, Plus, Search, Shield } from "lucide-react";

import {
  EmptyPanelState,
  PageHeader,
  WorkspacePanel,
} from "@/components/layout";
import { Button } from "@/components/ui/button";
import {
  BrowserLimitsDisclosure,
  DEFAULT_AUDIT_LIMIT,
  DEFAULT_POLICIES_LIMIT,
  PolicyAuditPanel,
  PolicyDetailPanel,
  PolicyEvaluationPanel,
  PolicyForm,
  PolicyListPanel,
  PolicySummaryPanel,
  PolicySyncBanner,
  useApprovePolicyMutation,
  useArchivePolicyMutation,
  useCreateOverrideMutation,
  useCreatePolicyDraftMutation,
  useEndOverrideMutation,
  useEvaluateDomainMutation,
  usePausePolicyMutation,
  usePoliciesQuery,
  usePolicyAuditEventsQuery,
  usePolicyDataSource,
  usePolicySummaryQuery,
  useResumePolicyMutation,
  useUpdatePolicyDraftMutation,
  type AuditOutcome,
  type CreatePolicyDraftInput,
  type PolicyCategory,
  type PolicyRecord,
  type PolicyStatus,
  type UpdatePolicyDraftInput,
} from "@/features/policies";
import { useDocumentTitle } from "@/hooks/use-document-title";

type WorkspaceTab = "policies" | "evaluation" | "audit";

type RightPanelState =
  | { mode: "idle" }
  | { mode: "create" }
  | { mode: "detail"; policyId: string }
  | { mode: "edit"; policy: PolicyRecord };

export function PoliciesPage() {
  useDocumentTitle("Policy Engine");

  const dataSource = usePolicyDataSource();
  const contractPending = dataSource.contractStatus === "pending";

  const [activeTab, setActiveTab] = useState<WorkspaceTab>("policies");
  const [statusFilter, setStatusFilter] = useState<PolicyStatus | "">("");
  const [categoryFilter, setCategoryFilter] = useState<PolicyCategory | "">("");
  const [searchFilter, setSearchFilter] = useState("");
  const [policyOffset, setPolicyOffset] = useState(0);

  const [auditActionFilter, setAuditActionFilter] = useState("");
  const [auditOutcomeFilter, setAuditOutcomeFilter] = useState<
    AuditOutcome | ""
  >("");
  const [auditOffset, setAuditOffset] = useState(0);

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
      ...(categoryFilter ? { category: categoryFilter } : {}),
      ...(searchFilter.trim() ? { search: searchFilter.trim() } : {}),
      limit: DEFAULT_POLICIES_LIMIT,
      offset: policyOffset,
    }),
    [categoryFilter, policyOffset, searchFilter, statusFilter],
  );

  const auditListParams = useMemo(
    () => ({
      ...(auditActionFilter.trim()
        ? { action: auditActionFilter.trim() }
        : {}),
      ...(auditOutcomeFilter ? { outcome: auditOutcomeFilter } : {}),
      limit: DEFAULT_AUDIT_LIMIT,
      offset: auditOffset,
    }),
    [auditActionFilter, auditOffset, auditOutcomeFilter],
  );

  const summaryQuery = usePolicySummaryQuery();
  const policiesQuery = usePoliciesQuery(policyListParams);
  const auditQuery = usePolicyAuditEventsQuery(
    auditListParams,
    activeTab === "audit",
  );

  const createMutation = useCreatePolicyDraftMutation();
  const updateMutation = useUpdatePolicyDraftMutation();
  const approveMutation = useApprovePolicyMutation();
  const pauseMutation = usePausePolicyMutation();
  const resumeMutation = useResumePolicyMutation();
  const createOverrideMutation = useCreateOverrideMutation();
  const endOverrideMutation = useEndOverrideMutation();
  const archiveMutation = useArchivePolicyMutation();
  const evaluateMutation = useEvaluateDomainMutation();

  const summary = summaryQuery.data?.data;
  const policies = policiesQuery.data?.data ?? [];
  const policiesTotal = policiesQuery.data?.meta.total ?? 0;
  const auditEvents = auditQuery.data?.data ?? [];
  const auditTotal = auditQuery.data?.meta.total ?? 0;

  const isActionBusy =
    approveMutation.isPending ||
    pauseMutation.isPending ||
    resumeMutation.isPending ||
    createOverrideMutation.isPending ||
    endOverrideMutation.isPending ||
    archiveMutation.isPending;

  const actionError =
    approveMutation.error ??
    pauseMutation.error ??
    resumeMutation.error ??
    createOverrideMutation.error ??
    endOverrideMutation.error ??
    archiveMutation.error;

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
    createOverrideMutation.reset();
    endOverrideMutation.reset();
    archiveMutation.reset();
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

  async function handleUpdate(
    policyId: string,
    payload: UpdatePolicyDraftInput,
  ) {
    try {
      const response = await updateMutation.mutateAsync({ policyId, payload });
      setStatusFeedback({
        policyId: response.data.id,
        message: "Policy updated.",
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

  async function handleEvaluateDomain(domain: string) {
    try {
      await evaluateMutation.mutateAsync(domain);
    } catch {
      // Exposed via evaluateMutation.error in PolicyEvaluationPanel.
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
        ? "Update name, category, domains, or rationale"
        : "Inspect status, approval, pause, and overrides";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Policy Engine"
        badge={contractPending ? "Contract pending" : "Browser-only"}
        description="User-approved browser domain restrictions, temporary overrides, and audit history"
        actions={
          <Button type="button" size="sm" onClick={openCreateMode}>
            <Plus />
            New Draft Policy
          </Button>
        }
      />

      <div className="min-h-0 flex-1 space-y-3.5 overflow-auto p-3.5">
        {summary ? (
          <PolicySyncBanner
            syncState={summary.sync_state}
            lastSyncedAt={summary.last_synced_at}
            note={summary.sync_note}
          />
        ) : null}

        <BrowserLimitsDisclosure />

        <PolicySummaryPanel
          summary={summary}
          isLoading={summaryQuery.isLoading}
          isError={summaryQuery.isError}
          error={summaryQuery.error}
          onRetry={() => {
            void summaryQuery.refetch();
          }}
        />

        <div className="grid min-h-0 grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
          <section aria-label="Policy workspace" className="min-h-0 space-y-2.5">
            <div
              role="tablist"
              aria-label="Policy Engine sections"
              className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-card p-1.5 shadow-xs"
            >
              <Button
                type="button"
                role="tab"
                aria-selected={activeTab === "policies"}
                variant={activeTab === "policies" ? "default" : "ghost"}
                size="sm"
                onClick={() => setActiveTab("policies")}
              >
                <Shield />
                Policies
              </Button>
              <Button
                type="button"
                role="tab"
                aria-selected={activeTab === "evaluation"}
                variant={activeTab === "evaluation" ? "default" : "ghost"}
                size="sm"
                onClick={() => setActiveTab("evaluation")}
              >
                <Search />
                Evaluation
              </Button>
              <Button
                type="button"
                role="tab"
                aria-selected={activeTab === "audit"}
                variant={activeTab === "audit" ? "default" : "ghost"}
                size="sm"
                onClick={() => setActiveTab("audit")}
              >
                <History />
                Audit Events
              </Button>
            </div>

            {activeTab === "policies" ? (
              <WorkspacePanel
                title="Restriction Policies"
                subtitle="Draft, approved, paused, and archived domain policies"
                badge={
                  policiesQuery.isSuccess
                    ? `${policiesTotal} total`
                    : undefined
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
                  categoryFilter={categoryFilter}
                  searchFilter={searchFilter}
                  contractPending={contractPending}
                  isLoading={policiesQuery.isLoading}
                  isFetching={policiesQuery.isFetching}
                  isError={policiesQuery.isError}
                  error={policiesQuery.error}
                  onStatusFilterChange={(nextStatus) => {
                    setStatusFilter(nextStatus);
                    setPolicyOffset(0);
                  }}
                  onCategoryFilterChange={(nextCategory) => {
                    setCategoryFilter(nextCategory);
                    setPolicyOffset(0);
                  }}
                  onSearchFilterChange={(nextSearch) => {
                    setSearchFilter(nextSearch);
                    setPolicyOffset(0);
                  }}
                  onClearFilters={() => {
                    setStatusFilter("");
                    setCategoryFilter("");
                    setSearchFilter("");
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
            ) : activeTab === "evaluation" ? (
              <WorkspacePanel
                title="Policy Evaluation"
                subtitle="Check how an exact domain evaluates against approved policies"
                icon={<Search className="h-3.5 w-3.5" />}
              >
                <PolicyEvaluationPanel
                  result={evaluateMutation.data?.data ?? null}
                  isEvaluating={evaluateMutation.isPending}
                  error={evaluateMutation.error}
                  onEvaluate={handleEvaluateDomain}
                />
              </WorkspacePanel>
            ) : (
              <WorkspacePanel
                title="Audit Events"
                subtitle="Record of policy approvals, pauses, overrides, and outcomes"
                badge={
                  auditQuery.isSuccess ? `${auditTotal} total` : undefined
                }
                icon={<History className="h-3.5 w-3.5" />}
              >
                <PolicyAuditPanel
                  events={auditEvents}
                  total={auditTotal}
                  limit={DEFAULT_AUDIT_LIMIT}
                  offset={auditOffset}
                  actionFilter={auditActionFilter}
                  outcomeFilter={auditOutcomeFilter}
                  contractPending={contractPending}
                  isLoading={auditQuery.isLoading}
                  isError={auditQuery.isError}
                  error={auditQuery.error}
                  onActionFilterChange={(nextAction) => {
                    setAuditActionFilter(nextAction);
                    setAuditOffset(0);
                  }}
                  onOutcomeFilterChange={(nextOutcome) => {
                    setAuditOutcomeFilter(nextOutcome);
                    setAuditOffset(0);
                  }}
                  onOffsetChange={setAuditOffset}
                  onRetry={() => {
                    void auditQuery.refetch();
                  }}
                />
              </WorkspacePanel>
            )}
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
                  key={panelState.policy.id}
                  mode="edit"
                  initialPolicy={panelState.policy}
                  isSubmitting={updateMutation.isPending}
                  submitError={updateMutation.error}
                  onCreate={handleCreate}
                  onUpdate={handleUpdate}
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
                  onApprove={(id) =>
                    runDetailAction(
                      id,
                      () => approveMutation.mutateAsync(id),
                      "Policy approved and marked eligible for extension delivery.",
                    )
                  }
                  onPause={(id) =>
                    runDetailAction(
                      id,
                      () => pauseMutation.mutateAsync(id),
                      "Policy paused.",
                    )
                  }
                  onResume={(id) =>
                    runDetailAction(
                      id,
                      () => resumeMutation.mutateAsync(id),
                      "Policy resumed.",
                    )
                  }
                  onCreateOverride={(id, payload) =>
                    runDetailAction(
                      id,
                      () =>
                        createOverrideMutation.mutateAsync({
                          policyId: id,
                          payload,
                        }),
                      "Temporary override applied.",
                    )
                  }
                  onEndOverride={(id) =>
                    runDetailAction(
                      id,
                      () => endOverrideMutation.mutateAsync(id),
                      "Override ended.",
                    )
                  }
                  onArchive={(id) =>
                    runDetailAction(
                      id,
                      () => archiveMutation.mutateAsync(id),
                      "Policy archived and removed from extension delivery.",
                    )
                  }
                />
              ) : (
                <EmptyPanelState
                  icon={<Shield className="h-5 w-5" />}
                  title="Select a policy to inspect"
                  description="Choose a policy to review its approval status, pause/resume controls, or temporary override — or create a new draft."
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
