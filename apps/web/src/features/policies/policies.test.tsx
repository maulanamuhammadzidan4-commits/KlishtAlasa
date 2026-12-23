import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { appRoutes } from "@/app/router";
import { ThemeProvider } from "@/app/theme-provider";
import {
  PolicyDataSourceProvider,
  POLICY_CONTRACT_PENDING_CODE,
  POLICY_CONTRACT_PENDING_MESSAGE,
  normalizeDomainInput,
  parseDomainsInput,
  validateEvaluationDomain,
  validateOverrideForm,
  validatePolicyForm,
  type AuditListParams,
  type CreatePolicyDraftInput,
  type CreatePolicyOverrideInput,
  type PolicyAuditEvent,
  type PolicyDataSource,
  type PolicyEvaluationResult,
  type PolicyListParams,
  type PolicyRecord,
  type PolicySummary,
  type UpdatePolicyDraftInput,
} from "@/features/policies";
import { ApiClientError } from "@/lib/api-client";

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderPoliciesRoute(dataSource?: PolicyDataSource) {
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter(appRoutes, {
    initialEntries: ["/policies"],
  });

  const tree = (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeProvider>
  );

  return render(
    dataSource ? (
      <PolicyDataSourceProvider dataSource={dataSource}>
        {tree}
      </PolicyDataSourceProvider>
    ) : (
      tree
    ),
  );
}

const DRAFT_POLICY: PolicyRecord = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Focus block: social media",
  description: "Limit scrolling during morning study block.",
  category: "social_media",
  domains: ["youtube.com", "x.com"],
  status: "draft",
  origin: "user",
  approved_at: null,
  paused_at: null,
  archived_at: null,
  active_override: null,
  created_at: "2026-12-23T00:00:00Z",
  updated_at: "2026-12-23T00:00:00Z",
};

const AI_DRAFT_POLICY: PolicyRecord = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Suggested anime restriction",
  description: "AI suggestion based on recent entertainment sessions.",
  category: "anime",
  domains: ["example-anime.test"],
  status: "draft",
  origin: "ai_suggested",
  approved_at: null,
  paused_at: null,
  archived_at: null,
  active_override: null,
  created_at: "2026-12-23T00:05:00Z",
  updated_at: "2026-12-23T00:05:00Z",
};

const APPROVED_POLICY: PolicyRecord = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Art site study rule",
  description: null,
  category: "art",
  domains: ["pinterest.com", "deviantart.com"],
  status: "approved",
  origin: "user",
  approved_at: "2026-12-23T01:00:00Z",
  paused_at: null,
  archived_at: null,
  active_override: null,
  created_at: "2026-12-23T00:10:00Z",
  updated_at: "2026-12-23T01:00:00Z",
};

const SAMPLE_AUDIT: PolicyAuditEvent = {
  id: "aaaa1111-1111-4111-8111-111111111111",
  actor_type: "user",
  actor_id: "user-0001-abcd",
  action: "policy.approved",
  resource_type: "policy",
  resource_id: APPROVED_POLICY.id,
  outcome: "succeeded",
  occurred_at: "2026-12-23T01:00:00Z",
  minimal_metadata: { domain_count: 2 },
};

function createStubDataSource(
  initialPolicies: PolicyRecord[] = [
    DRAFT_POLICY,
    AI_DRAFT_POLICY,
    APPROVED_POLICY,
  ],
  overrides: Partial<PolicyDataSource> = {},
): PolicyDataSource & { policies: PolicyRecord[]; audits: PolicyAuditEvent[] } {
  const state = {
    policies: initialPolicies.map((p) => ({ ...p, domains: [...p.domains] })),
    audits: [SAMPLE_AUDIT],
  };

  function computeSummary(): PolicySummary {
    return {
      contract_status: "connected",
      sync_state: "synced",
      last_synced_at: "2026-12-23T01:05:00Z",
      sync_note: null,
      approved_active_count: state.policies.filter(
        (p) => p.status === "approved" && p.active_override === null,
      ).length,
      draft_count: state.policies.filter((p) => p.status === "draft").length,
      ai_suggested_draft_count: state.policies.filter(
        (p) => p.status === "draft" && p.origin === "ai_suggested",
      ).length,
      paused_count: state.policies.filter((p) => p.status === "paused").length,
      active_override_count: state.policies.filter(
        (p) => p.active_override !== null,
      ).length,
      archived_count: state.policies.filter((p) => p.status === "archived")
        .length,
    };
  }

  function findPolicy(id: string): PolicyRecord {
    const found = state.policies.find((p) => p.id === id);
    if (!found) {
      throw new ApiClientError(404, {
        code: "NOT_FOUND",
        message: "Policy not found.",
      });
    }
    return found;
  }

  const base: PolicyDataSource & {
    policies: PolicyRecord[];
    audits: PolicyAuditEvent[];
  } = {
    contractStatus: "connected",
    policies: state.policies,
    audits: state.audits,
    async listPolicies(params: PolicyListParams) {
      const filtered = state.policies.filter((policy) => {
        if (params.status && policy.status !== params.status) return false;
        if (params.category && policy.category !== params.category) return false;
        if (params.search) {
          const term = params.search.toLowerCase();
          const inName = policy.name.toLowerCase().includes(term);
          const inDomain = policy.domains.some((d) => d.includes(term));
          if (!inName && !inDomain) return false;
        }
        return true;
      });
      const limit = params.limit ?? 20;
      const offset = params.offset ?? 0;
      return {
        data: filtered.slice(offset, offset + limit),
        meta: { limit, offset, total: filtered.length },
      };
    },
    async getPolicy(policyId: string) {
      return { data: findPolicy(policyId) };
    },
    async getSummary() {
      return { data: computeSummary() };
    },
    async listAuditEvents(params: AuditListParams) {
      const filtered = state.audits.filter((event) => {
        if (params.outcome && event.outcome !== params.outcome) return false;
        if (
          params.action &&
          !event.action.toLowerCase().includes(params.action.toLowerCase())
        ) {
          return false;
        }
        return true;
      });
      const limit = params.limit ?? 20;
      const offset = params.offset ?? 0;
      return {
        data: filtered.slice(offset, offset + limit),
        meta: { limit, offset, total: filtered.length },
      };
    },
    async evaluateDomain(domain: string) {
      const match = state.policies.find(
        (p) => p.status !== "archived" && p.domains.includes(domain),
      );
      let result: PolicyEvaluationResult;
      if (!match || match.status === "draft") {
        result = {
          domain,
          decision: match ? "not_applicable" : "allowed",
          reason: match
            ? "Matched policy is still a draft and is never enforced before approval."
            : "No approved policy matches this domain.",
          matched_policy_id: match?.id ?? null,
          matched_policy_name: match?.name ?? null,
          policy_status: match?.status ?? null,
          override_expires_at: null,
          sync_state: "synced",
          evaluated_at: "2026-12-23T01:10:00Z",
        };
      } else if (match.status === "paused") {
        result = {
          domain,
          decision: "paused",
          reason: "Matched policy is currently paused.",
          matched_policy_id: match.id,
          matched_policy_name: match.name,
          policy_status: match.status,
          override_expires_at: null,
          sync_state: "synced",
          evaluated_at: "2026-12-23T01:10:00Z",
        };
      } else if (match.active_override) {
        result = {
          domain,
          decision: "overridden",
          reason: `Overridden: ${match.active_override.reason}`,
          matched_policy_id: match.id,
          matched_policy_name: match.name,
          policy_status: match.status,
          override_expires_at: match.active_override.expires_at,
          sync_state: "synced",
          evaluated_at: "2026-12-23T01:10:00Z",
        };
      } else {
        result = {
          domain,
          decision: "restricted",
          reason: "Matched an approved active policy.",
          matched_policy_id: match.id,
          matched_policy_name: match.name,
          policy_status: match.status,
          override_expires_at: null,
          sync_state: "synced",
          evaluated_at: "2026-12-23T01:10:00Z",
        };
      }
      return { data: result };
    },
    async createPolicyDraft(payload: CreatePolicyDraftInput) {
      const created: PolicyRecord = {
        id: "99999999-9999-4999-8999-999999999999",
        name: payload.name,
        description: payload.description ?? null,
        category: payload.category,
        domains: payload.domains,
        status: "draft",
        origin: "user",
        approved_at: null,
        paused_at: null,
        archived_at: null,
        active_override: null,
        created_at: "2026-12-23T02:00:00Z",
        updated_at: "2026-12-23T02:00:00Z",
      };
      state.policies.unshift(created);
      state.audits.unshift({
        id: `audit-${state.audits.length + 1}`,
        actor_type: "user",
        actor_id: "user-0001",
        action: "policy.draft_created",
        resource_type: "policy",
        resource_id: created.id,
        outcome: "succeeded",
        occurred_at: "2026-12-23T02:00:00Z",
        minimal_metadata: null,
      });
      return { data: created };
    },
    async updatePolicyDraft(policyId: string, payload: UpdatePolicyDraftInput) {
      const policy = findPolicy(policyId);
      Object.assign(policy, {
        ...payload,
        updated_at: "2026-12-23T02:10:00Z",
      });
      return { data: { ...policy } };
    },
    async approvePolicy(policyId: string) {
      const policy = findPolicy(policyId);
      policy.status = "approved";
      policy.approved_at = "2026-12-23T02:15:00Z";
      policy.updated_at = "2026-12-23T02:15:00Z";
      return { data: { ...policy } };
    },
    async pausePolicy(policyId: string) {
      const policy = findPolicy(policyId);
      policy.status = "paused";
      policy.paused_at = "2026-12-23T02:20:00Z";
      policy.updated_at = "2026-12-23T02:20:00Z";
      return { data: { ...policy } };
    },
    async resumePolicy(policyId: string) {
      const policy = findPolicy(policyId);
      policy.status = "approved";
      policy.paused_at = null;
      policy.updated_at = "2026-12-23T02:25:00Z";
      return { data: { ...policy } };
    },
    async createOverride(policyId: string, payload: CreatePolicyOverrideInput) {
      const policy = findPolicy(policyId);
      policy.active_override = {
        id: "override-1",
        policy_id: policyId,
        reason: payload.reason,
        started_at: "2026-12-23T02:30:00Z",
        expires_at: "2026-12-23T03:00:00Z",
        ended_at: null,
      };
      return { data: { ...policy } };
    },
    async endOverride(policyId: string) {
      const policy = findPolicy(policyId);
      policy.active_override = null;
      return { data: { ...policy } };
    },
    async archivePolicy(policyId: string) {
      const policy = findPolicy(policyId);
      policy.status = "archived";
      policy.active_override = null;
      policy.archived_at = "2026-12-23T02:40:00Z";
      return { data: { ...policy } };
    },
    ...overrides,
  };

  return base;
}

describe("Policy Engine validation helpers", () => {
  it("normalizes domains without stripping www.", () => {
    expect(normalizeDomainInput("  YouTube.COM.  ")).toBe("youtube.com");
    expect(normalizeDomainInput("WWW.Example.Org..")).toBe("www.example.org");
  });

  it("parses valid, invalid, and duplicate domain entries", () => {
    const parsed = parseDomainsInput(
      "YouTube.com., https://bad.com, *.x.com, youtube.com, pinterest.com",
    );
    expect(parsed.domains).toEqual(["youtube.com", "pinterest.com"]);
    expect(parsed.invalidEntries).toEqual(["https://bad.com", "*.x.com"]);
    expect(parsed.duplicateEntries).toEqual(["youtube.com"]);
  });

  it("validates policy draft form fields", () => {
    const invalid = validatePolicyForm(
      {
        name: "   ",
        category: "social_media",
        domainsText: "http://youtube.com/watch?v=1",
        description: "x".repeat(1001),
      },
      "create",
    );
    expect(invalid.errors.name).toBe("Policy name is required.");
    expect(invalid.errors.domainsText).toContain("invalid:");
    expect(invalid.errors.description).toContain("1000 characters");

    const valid = validatePolicyForm(
      {
        name: "Study block",
        category: "anime",
        domainsText: "Example.com.\nwww.example.com",
        description: "Keep focus.",
      },
      "create",
    );
    expect(valid.errors).toEqual({});
    expect(valid.createPayload).toEqual({
      name: "Study block",
      category: "anime",
      domains: ["example.com", "www.example.com"],
      description: "Keep focus.",
    });
  });

  it("validates override reason and duration boundaries", () => {
    expect(
      validateOverrideForm({ reason: "", durationMinutes: "0" }).errors,
    ).toEqual({
      reason: "Provide a brief reason for the temporary override.",
      durationMinutes: "Duration must be a whole number between 1 and 1440 minutes.",
    });
    expect(
      validateOverrideForm({ reason: "Checking docs", durationMinutes: "1441" })
        .errors.durationMinutes,
    ).toBeDefined();
    expect(
      validateOverrideForm({ reason: "Checking docs", durationMinutes: "30" })
        .payload,
    ).toEqual({ reason: "Checking docs", duration_minutes: 30 });
  });

  it("validates evaluation domain input", () => {
    expect(validateEvaluationDomain("").error).toBeDefined();
    expect(validateEvaluationDomain("https://x.com").error).toBeDefined();
    expect(validateEvaluationDomain("X.COM.").domain).toBe("x.com");
  });
});

describe("PoliciesPage contract-pending baseline", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("makes zero fetch calls and discloses contract-pending and browser limits", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    renderPoliciesRoute();

    expect(
      await screen.findByText(
        "API contract pending — policy enforcement is inactive",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Uma Musume Pretty Derby, Riichi City, Minecraft/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText("No policies loaded (API contract pending)"),
    ).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("surfaces explicit 501 contract-pending error on draft submit without pretending it saved", async () => {
    renderPoliciesRoute();

    fireEvent.click(
      await screen.findByRole("button", { name: "New Draft Policy" }),
    );
    fireEvent.change(screen.getByLabelText("Policy Name"), {
      target: { value: "Morning study" },
    });
    fireEvent.change(screen.getByLabelText("Target Domains"), {
      target: { value: "youtube.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Draft" }));

    expect(
      await screen.findByText(POLICY_CONTRACT_PENDING_MESSAGE),
    ).toBeInTheDocument();
    expect(POLICY_CONTRACT_PENDING_CODE).toBe("POLICY_CONTRACT_PENDING");
  });
});

describe("PoliciesPage interactive workflows (stubbed data source)", () => {
  it("creates a draft policy, approves an AI-suggested policy after confirmation, and pauses/resumes it", async () => {
    const dataSource = createStubDataSource();
    renderPoliciesRoute(dataSource);

    // Wait for list load
    expect(
      await screen.findByText("Focus block: social media"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Suggested anime restriction"),
    ).toBeInTheDocument();

    // Create a draft
    fireEvent.click(screen.getByRole("button", { name: "New Draft Policy" }));
    fireEvent.change(screen.getByLabelText("Policy Name"), {
      target: { value: "Evening block" },
    });
    fireEvent.change(screen.getByLabelText("Target Domains"), {
      target: { value: "reddit.com." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Draft" }));

    expect(
      await screen.findByText(
        "Draft policy created (not enforced until approved).",
      ),
    ).toBeInTheDocument();
    const inspector = screen.getByLabelText("Policy inspector");
    expect(within(inspector).getByText("Not enforced")).toBeInTheDocument();

    // Select AI-suggested draft and verify non-enforced note + confirmation flow
    fireEvent.click(
      screen.getByRole("button", { name: /Suggested anime restriction/i }),
    );
    expect(
      await screen.findByText(/suggested by the AI Supervisor/i),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Approve & Activate" }),
    );
    const approveDialog = screen.getByRole("alertdialog", {
      name: "Confirm policy approval",
    });
    fireEvent.click(
      within(approveDialog).getByRole("button", { name: "Confirm Approval" }),
    );

    expect(
      await screen.findByText(
        "Policy approved and marked eligible for extension delivery.",
      ),
    ).toBeInTheDocument();

    // Pause then resume
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(await screen.findByText("Policy paused.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(await screen.findByText("Policy resumed.")).toBeInTheDocument();
  });

  it("supports creating and ending a temporary override with validation", async () => {
    const dataSource = createStubDataSource([APPROVED_POLICY]);
    renderPoliciesRoute(dataSource);

    fireEvent.click(
      await screen.findByRole("button", { name: /Art site study rule/i }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Override" }));

    // Trigger validation error
    fireEvent.click(screen.getByRole("button", { name: "Apply Override" }));
    expect(
      screen.getByText("Provide a brief reason for the temporary override."),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Reason"), {
      target: { value: "Reference check" },
    });
    fireEvent.change(screen.getByLabelText(/Duration/i), {
      target: { value: "45" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply Override" }));

    expect(
      await screen.findByText("Temporary override active"),
    ).toBeInTheDocument();
    expect(screen.getByText("Reason: Reference check")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "End Override" }));
    expect(await screen.findByText("Override ended.")).toBeInTheDocument();
  });

  it("evaluates domains and shows draft vs restricted decisions", async () => {
    const dataSource = createStubDataSource([DRAFT_POLICY, APPROVED_POLICY]);
    renderPoliciesRoute(dataSource);

    fireEvent.click(await screen.findByRole("tab", { name: "Evaluation" }));

    fireEvent.change(screen.getByLabelText("Domain to evaluate"), {
      target: { value: "youtube.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Evaluate" }));

    const draftResult = await screen.findByLabelText("Evaluation result");
    expect(within(draftResult).getByText("Not applicable")).toBeInTheDocument();
    expect(
      within(draftResult).getByText(/still a draft and is never enforced/i),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Domain to evaluate"), {
      target: { value: "pinterest.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Evaluate" }));

    await waitFor(() => {
      expect(screen.getByText("Restricted")).toBeInTheDocument();
    });
  });

  it("discloses stale extension sync status and displays audit events", async () => {
    const dataSource = createStubDataSource([APPROVED_POLICY], {
      async getSummary() {
        return {
          data: {
            contract_status: "connected",
            sync_state: "stale",
            last_synced_at: "2026-12-22T12:00:00Z",
            sync_note: "Last heartbeat was 13 hours ago.",
            approved_active_count: 1,
            draft_count: 0,
            ai_suggested_draft_count: 0,
            paused_count: 0,
            active_override_count: 0,
            archived_count: 0,
          },
        };
      },
    });

    renderPoliciesRoute(dataSource);

    expect(
      await screen.findByText("Extension policy sync is stale"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Last heartbeat was 13 hours ago."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Audit Events" }));
    const auditRow = (
      await screen.findByText("policy.approved")
    ).closest("tr");
    expect(auditRow).not.toBeNull();
    expect(
      within(auditRow as HTMLElement).getByText("Succeeded"),
    ).toBeInTheDocument();
  });

  it("displays API validation error details and retry on list failure", async () => {
    const listPolicies = vi
      .fn<PolicyDataSource["listPolicies"]>()
      .mockRejectedValueOnce(
        new ApiClientError(500, {
          code: "INTERNAL_ERROR",
          message: "Database unavailable.",
          details: [{ field: "policies", issue: "Connection reset" }],
        }),
      )
      .mockResolvedValueOnce({
        data: [APPROVED_POLICY],
        meta: { limit: 20, offset: 0, total: 1 },
      });

    const dataSource = createStubDataSource([APPROVED_POLICY], {
      listPolicies,
    });
    renderPoliciesRoute(dataSource);

    expect(
      await screen.findByText("Database unavailable."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("policies: Connection reset"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByText("Art site study rule"),
    ).toBeInTheDocument();
    expect(listPolicies).toHaveBeenCalledTimes(2);
  });

  it("archives a policy after confirmation dialog", async () => {
    const dataSource = createStubDataSource([APPROVED_POLICY]);
    renderPoliciesRoute(dataSource);

    fireEvent.click(
      await screen.findByRole("button", { name: /Art site study rule/i }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
    const dialog = screen.getByRole("alertdialog", {
      name: "Confirm policy archival",
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Confirm Archive" }),
    );

    expect(
      await screen.findByText(
        "Policy archived and removed from extension delivery.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("This policy is archived and cannot be enforced or edited."),
    ).toBeInTheDocument();
  });
});
