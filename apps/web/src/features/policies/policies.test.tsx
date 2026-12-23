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
  doesEditChangeRule,
  normalizeDomainInput,
  parseDomainsInput,
  POLICY_CONTRACT_PENDING_CODE,
  POLICY_CONTRACT_PENDING_MESSAGE,
  PolicyDataSourceProvider,
  validateOverrideForm,
  validatePolicyForm,
  type CreatePolicyDraftInput,
  type PolicyDataSource,
  type PolicyListParams,
  type PolicyRecord,
  type PolicyTransitionInput,
  type ProvisionalCreateOverrideInput,
  type UpdatePolicyInput,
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
  name: "Focus block",
  description: "Limit scrolling during morning study block.",
  status: "draft",
  rule_type: "block_domains",
  rule_config: { domains: ["youtube.com", "x.com"] },
  rule_config_version: 1,
  created_by: "user",
  revision: 1,
  approved_at: null,
  created_at: "2026-12-23T00:00:00Z",
  updated_at: "2026-12-23T00:00:00Z",
};

const AI_DRAFT_POLICY: PolicyRecord = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Suggested anime rule",
  description: "AI suggestion requiring explicit approval.",
  status: "draft",
  rule_type: "block_domains",
  rule_config: { domains: ["example-anime.test"] },
  rule_config_version: 1,
  created_by: "ai",
  revision: 1,
  approved_at: null,
  created_at: "2026-12-23T00:05:00Z",
  updated_at: "2026-12-23T00:05:00Z",
};

const ACTIVE_POLICY: PolicyRecord = {
  id: "33333333-3333-4333-8333-333333333333",
  name: "Art study rule",
  description: "Keep references focused.",
  status: "active",
  rule_type: "block_domains",
  rule_config: { domains: ["pinterest.com", "deviantart.com"] },
  rule_config_version: 1,
  created_by: "user",
  revision: 2,
  approved_at: "2026-12-23T01:00:00Z",
  created_at: "2026-12-23T00:10:00Z",
  updated_at: "2026-12-23T01:00:00Z",
};

const PAUSED_POLICY: PolicyRecord = {
  id: "44444444-4444-4444-8444-444444444444",
  name: "Evening rule",
  description: null,
  status: "paused",
  rule_type: "block_domains",
  rule_config: { domains: ["reddit.com"] },
  rule_config_version: 1,
  created_by: "user",
  revision: 3,
  approved_at: "2026-12-23T01:00:00Z",
  created_at: "2026-12-23T00:15:00Z",
  updated_at: "2026-12-23T01:30:00Z",
};

function clonePolicy(p: PolicyRecord): PolicyRecord {
  return {
    ...p,
    rule_config: { domains: [...p.rule_config.domains] },
    provisional_overrides: p.provisional_overrides
      ? [...p.provisional_overrides]
      : undefined,
  };
}

function createStubDataSource(
  initialPolicies: PolicyRecord[] = [
    DRAFT_POLICY,
    AI_DRAFT_POLICY,
    ACTIVE_POLICY,
    PAUSED_POLICY,
  ],
  overrides: Partial<PolicyDataSource> = {},
) {
  const policies = initialPolicies.map(clonePolicy);

  function find(id: string): PolicyRecord {
    const found = policies.find((p) => p.id === id);
    if (!found) {
      throw new ApiClientError(404, {
        code: "NOT_FOUND",
        message: "Policy not found.",
      });
    }
    return found;
  }

  function assertRevision(policy: PolicyRecord, revision: number) {
    if (policy.revision !== revision) {
      throw new ApiClientError(409, {
        code: "CONFLICT",
        message:
          "The policy was changed since this revision. Reload it and try again.",
      });
    }
  }

  const dataSource: PolicyDataSource = {
    contractStatus: "connected",
    async listPolicies(params: PolicyListParams) {
      const filtered = policies.filter((p) =>
        params.status ? p.status === params.status : true,
      );
      const limit = params.limit ?? 50;
      const offset = params.offset ?? 0;
      return {
        data: filtered.slice(offset, offset + limit).map(clonePolicy),
        meta: { limit, offset, total: filtered.length },
      };
    },
    async getPolicy(policyId: string) {
      return { data: clonePolicy(find(policyId)) };
    },
    async createPolicyDraft(payload: CreatePolicyDraftInput) {
      const created: PolicyRecord = {
        id: "99999999-9999-4999-8999-999999999999",
        name: payload.name,
        description: payload.description ?? null,
        status: "draft",
        rule_type: payload.rule_type,
        rule_config: { domains: [...payload.rule_config.domains] },
        rule_config_version: 1,
        created_by: "user",
        revision: 1,
        approved_at: null,
        created_at: "2026-12-23T02:00:00Z",
        updated_at: "2026-12-23T02:00:00Z",
      };
      policies.unshift(created);
      return { data: clonePolicy(created) };
    },
    async updatePolicy(policyId: string, payload: UpdatePolicyInput) {
      const policy = find(policyId);
      assertRevision(policy, payload.revision);
      const ruleChanged =
        payload.rule_type !== undefined || payload.rule_config !== undefined;
      if (payload.name !== undefined) policy.name = payload.name;
      if (payload.description !== undefined)
        policy.description = payload.description;
      if (payload.rule_type !== undefined) policy.rule_type = payload.rule_type;
      if (payload.rule_config !== undefined)
        policy.rule_config = { domains: [...payload.rule_config.domains] };
      if (ruleChanged) {
        policy.status = "draft";
        policy.approved_at = null;
      }
      policy.revision += 1;
      policy.updated_at = "2026-12-23T02:10:00Z";
      return { data: clonePolicy(policy) };
    },
    async approvePolicy(policyId: string, payload: PolicyTransitionInput) {
      const policy = find(policyId);
      assertRevision(policy, payload.revision);
      if (policy.status !== "draft") {
        throw new ApiClientError(400, {
          code: "INVALID_OPERATION",
          message: `Cannot approve a policy that is ${policy.status}.`,
        });
      }
      policy.status = "active";
      policy.approved_at = "2026-12-23T02:15:00Z";
      policy.revision += 1;
      return { data: clonePolicy(policy) };
    },
    async pausePolicy(policyId: string, payload: PolicyTransitionInput) {
      const policy = find(policyId);
      assertRevision(policy, payload.revision);
      if (policy.status !== "active") {
        throw new ApiClientError(400, {
          code: "INVALID_OPERATION",
          message: `Cannot pause a policy that is ${policy.status}.`,
        });
      }
      policy.status = "paused";
      policy.revision += 1;
      return { data: clonePolicy(policy) };
    },
    async resumePolicy(policyId: string, payload: PolicyTransitionInput) {
      const policy = find(policyId);
      assertRevision(policy, payload.revision);
      if (policy.status !== "paused") {
        throw new ApiClientError(400, {
          code: "INVALID_OPERATION",
          message: `Cannot resume a policy that is ${policy.status}.`,
        });
      }
      policy.status = "active";
      policy.revision += 1;
      return { data: clonePolicy(policy) };
    },
    async createProvisionalOverride(
      policyId: string,
      payload: ProvisionalCreateOverrideInput,
    ) {
      const policy = find(policyId);
      policy.provisional_overrides = [
        {
          ...payload,
          expires_at: "2026-12-23T02:45:00Z",
        },
      ];
      return { data: clonePolicy(policy) };
    },
    ...overrides,
  };

  return { dataSource, policies };
}

describe("M5 reconciled domain & form validation", () => {
  it("strips only one trailing dot and preserves www.", () => {
    expect(normalizeDomainInput("  YouTube.COM.  ")).toBe("youtube.com");
    expect(normalizeDomainInput("WWW.Example.Org.")).toBe("www.example.org");
    expect(normalizeDomainInput("example.com..")).toBe("example.com.");
  });

  it("deduplicates preserving order and rejects IPv4, localhost, schemes, and wildcards", () => {
    const parsed = parseDomainsInput(
      "YouTube.com., https://bad.com, 127.0.0.1, localhost, *.x.com, youtube.com, pinterest.com",
    );
    expect(parsed.domains).toEqual(["youtube.com", "pinterest.com"]);
    expect(parsed.deduplicatedCount).toBe(1);
    expect(parsed.invalidEntries).toEqual([
      "https://bad.com",
      "127.0.0.1",
      "localhost",
      "*.x.com",
    ]);
  });

  it("accepts up to 2000-character descriptions and omits unchanged fields on PATCH", () => {
    const validCreate = validatePolicyForm(
      {
        name: "Long note",
        ruleType: "block_domains",
        domainsText: "example.com",
        description: "a".repeat(2000),
      },
      { mode: "create" },
    );
    expect(validCreate.errors).toEqual({});

    const tooLong = validatePolicyForm(
      {
        name: "Too long",
        ruleType: "block_domains",
        domainsText: "example.com",
        description: "a".repeat(2001),
      },
      { mode: "create" },
    );
    expect(tooLong.errors.description).toContain("2000 characters");

    const metadataOnlyPatch = validatePolicyForm(
      {
        name: "Renamed art rule",
        ruleType: "block_domains",
        domainsText: "pinterest.com\ndeviantart.com",
        description: "Keep references focused.",
      },
      { mode: "edit", initialPolicy: ACTIVE_POLICY },
    );
    expect(metadataOnlyPatch.updatePayload).toEqual({
      revision: 2,
      name: "Renamed art rule",
    });
  });

  it("detects rule changes vs metadata-only changes", () => {
    expect(
      doesEditChangeRule(ACTIVE_POLICY, {
        name: "New name",
        ruleType: "block_domains",
        domainsText: "pinterest.com\ndeviantart.com",
        description: "New note",
      }),
    ).toBe(false);

    expect(
      doesEditChangeRule(ACTIVE_POLICY, {
        name: ACTIVE_POLICY.name,
        ruleType: "block_domains",
        domainsText: "pinterest.com",
        description: ACTIVE_POLICY.description ?? "",
      }),
    ).toBe(true);
  });

  it("validates provisional override against policy domains and 5/15/30-min options", () => {
    expect(
      validateOverrideForm(
        { domain: "other.com", reason: "", durationMinutes: "60" },
        ["pinterest.com"],
      ).errors,
    ).toEqual({
      domain: "Select one domain from this policy.",
      reason: "Provide a reason for the temporary override.",
      durationMinutes: "Select 5, 15, or 30 minutes.",
    });

    expect(
      validateOverrideForm(
        { domain: "pinterest.com", reason: "Check reference", durationMinutes: "15" },
        ["pinterest.com"],
      ).payload,
    ).toEqual({
      domain: "pinterest.com",
      reason: "Check reference",
      duration_minutes: 15,
    });
  });
});

describe("PoliciesPage contract-pending baseline", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("makes zero fetch calls, discloses pending override contract, and omits archive/delete/audit/eval UI", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    renderPoliciesRoute();

    expect(
      await screen.findByText(
        "Awaiting final backend override contract — live API not connected",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Uma Musume Pretty Derby, Riichi City, Minecraft/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Audit Events" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Evaluation" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("surfaces explicit 501 contract-pending error on draft submit", async () => {
    renderPoliciesRoute();

    fireEvent.click(
      await screen.findByRole("button", { name: "New Draft Policy" }),
    );
    fireEvent.change(screen.getByLabelText("Policy Name"), {
      target: { value: "Focus" },
    });
    fireEvent.change(screen.getByLabelText("Blocked Domains"), {
      target: { value: "youtube.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Draft" }));

    expect(
      await screen.findByText(POLICY_CONTRACT_PENDING_MESSAGE),
    ).toBeInTheDocument();
    expect(POLICY_CONTRACT_PENDING_CODE).toBe("POLICY_CONTRACT_PENDING");
  });
});

describe("PoliciesPage reconciled workflows (stubbed data source)", () => {
  it("warns before returning an active policy to draft on rule edit, and keeps status on metadata-only edit", async () => {
    const { dataSource } = createStubDataSource([ACTIVE_POLICY]);
    renderPoliciesRoute(dataSource);

    fireEvent.click(
      await screen.findByRole("button", { name: /Art study rule/i }),
    );
    expect(
      await screen.findByText(
        "Archive and delete are not part of the M5 v1 backend contract.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();

    // Metadata-only edit preserves status and shows no reset warning
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Policy Name"), {
      target: { value: "Art study rule v2" },
    });
    expect(
      screen.getByText(/keeps this policy/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Rule change resets approval/i)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByText("Policy updated.")).toBeInTheDocument();

    // Rule edit on active policy shows warning BEFORE saving and reverts to draft
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Blocked Domains"), {
      target: { value: "pinterest.com" },
    });
    expect(
      screen.getByText(/Rule change resets approval/i),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Save & Return to Draft" }),
    );

    expect(
      await screen.findByText(
        "Rule updated. Policy returned to draft (not enforced) until re-approved.",
      ),
    ).toBeInTheDocument();
  });

  it("shows the draft-reset warning when editing rule domains on a paused policy", async () => {
    const { dataSource } = createStubDataSource([PAUSED_POLICY]);
    renderPoliciesRoute(dataSource);

    fireEvent.click(
      await screen.findByRole("button", { name: /Evening rule/i }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Blocked Domains"), {
      target: { value: "reddit.com\nx.com" },
    });

    expect(
      screen.getByText(/on a paused policy returns it to/i),
    ).toBeInTheDocument();
  });

  it("requires explicit approval for AI-created drafts and passes revision on transitions", async () => {
    const { dataSource } = createStubDataSource([AI_DRAFT_POLICY]);
    const approveSpy = vi.spyOn(dataSource, "approvePolicy");
    renderPoliciesRoute(dataSource);

    fireEvent.click(
      await screen.findByRole("button", { name: /Suggested anime rule/i }),
    );
    expect(
      await screen.findByText(/created by the AI Supervisor/i),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Approve & Activate" }),
    );
    const dialog = screen.getByRole("alertdialog", {
      name: "Confirm policy approval",
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Confirm Approval" }),
    );

    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith(AI_DRAFT_POLICY.id, {
        revision: 1,
      });
    });
    expect(
      await screen.findByText(
        "Policy approved and offered to the browser extension.",
      ),
    ).toBeInTheDocument();
  });

  it("handles 409 CONFLICT with Reload Latest Policy recovery", async () => {
    const { dataSource, policies } = createStubDataSource([ACTIVE_POLICY]);
    const pauseMock = vi
      .fn<PolicyDataSource["pausePolicy"]>()
      .mockImplementationOnce(async () => {
        // Simulate another client advancing revision to 5
        policies[0].revision = 5;
        policies[0].name = "Art study rule (remote)";
        throw new ApiClientError(409, {
          code: "CONFLICT",
          message:
            "The policy was changed since this revision. Reload it and try again.",
        });
      });

    dataSource.pausePolicy = pauseMock;
    renderPoliciesRoute(dataSource);

    fireEvent.click(
      await screen.findByRole("button", { name: /Art study rule/i }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Pause" }));

    expect(
      await screen.findByText("Revision conflict (409)"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Reload Latest Policy" }),
    );
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Art study rule (remote)",
      }),
    ).toBeInTheDocument();
  });

  it("renders provisional single-domain override form with 5/15/30-min options and schema-pending notice", async () => {
    const { dataSource } = createStubDataSource([ACTIVE_POLICY]);
    renderPoliciesRoute(dataSource);

    fireEvent.click(
      await screen.findByRole("button", { name: /Art study rule/i }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Override (pending)" }),
    );

    const form = screen.getByRole("form", {
      name: "Temporary domain override",
    });
    expect(within(form).getByText("Schema pending")).toBeInTheDocument();
    expect(
      within(form).getByText(/does not affect other policies/i),
    ).toBeInTheDocument();

    const durationSelect = within(form).getByLabelText("Duration (auto-expires)");
    const options = within(durationSelect)
      .getAllByRole("option")
      .map((opt) => (opt as HTMLOptionElement).value);
    expect(options).toEqual(["5", "15", "30"]);

    fireEvent.change(within(form).getByLabelText("Reason (required)"), {
      target: { value: "Reference check" },
    });
    fireEvent.change(durationSelect, { target: { value: "30" } });
    fireEvent.click(
      within(form).getByRole("button", { name: "Request Override" }),
    );

    expect(
      await screen.findByText("Active domain overrides (provisional)"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/30 min.*Reference check/i),
    ).toBeInTheDocument();
  });
});
