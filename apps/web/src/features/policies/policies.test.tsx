import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appRoutes } from "@/app/router";
import { ThemeProvider } from "@/app/theme-provider";
import {
  doesEditChangeRule,
  findOverlappingActivePolicies,
  isDomainCoveredBy,
  isOverrideLive,
  isValidDomain,
  normalizeDomainInput,
  parseDomainsInput,
  validateOverrideForm,
  validatePolicyForm,
} from "@/features/policies";
import { env } from "@/lib/env";
import type { PolicyOverride, PolicyRecord } from "@/types/policies";

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderPoliciesRoute() {
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter(appRoutes, {
    initialEntries: ["/policies"],
  });

  return render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

interface RecordedRequest {
  url: string;
  method: string;
  contentType: string | null;
  body: unknown;
}

function makePolicy(overrides: Partial<PolicyRecord> = {}): PolicyRecord {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Focus block",
    description: "Limit distractions during study.",
    status: "draft",
    rule_type: "block_domains",
    rule_config: { domains: ["youtube.com", "x.com"] },
    rule_config_version: 1,
    created_by: "user",
    revision: 1,
    active_overrides: [],
    approved_at: null,
    created_at: "2026-12-23T00:00:00Z",
    updated_at: "2026-12-23T00:00:00Z",
    ...overrides,
  };
}

function makeOverride(overrides: Partial<PolicyOverride> = {}): PolicyOverride {
  return {
    id: "aaaa1111-1111-4111-8111-111111111111",
    domain: "youtube.com",
    reason: "Lecture video",
    duration_minutes: 15,
    created_at: "2026-12-23T02:00:00Z",
    expires_at: "2026-12-23T02:15:00Z",
    ...overrides,
  };
}

const AI_DRAFT = makePolicy({
  id: "22222222-2222-4222-8222-222222222222",
  name: "Suggested anime rule",
  description: "AI suggestion requiring explicit approval.",
  status: "draft",
  rule_config: { domains: ["example-anime.test"] },
  created_by: "ai",
  revision: 1,
});

const ACTIVE_FOCUS = makePolicy({
  id: "33333333-3333-4333-8333-333333333333",
  name: "Focus",
  description: "Core distraction rule",
  status: "active",
  rule_config: { domains: ["youtube.com", "x.com"] },
  revision: 4,
  approved_at: "2026-12-23T01:00:00Z",
});

const ACTIVE_SECONDARY = makePolicy({
  id: "44444444-4444-4444-8444-444444444444",
  name: "Evening Block",
  description: "Second active rule covering YouTube",
  status: "active",
  rule_config: { domains: ["youtube.com"] },
  revision: 2,
  approved_at: "2026-12-23T01:10:00Z",
});

const PAUSED_POLICY = makePolicy({
  id: "55555555-5555-4555-8555-555555555555",
  name: "Art study rule",
  description: null,
  status: "paused",
  rule_config: { domains: ["pinterest.com"] },
  revision: 3,
  approved_at: "2026-12-23T01:00:00Z",
});

function installFetchMock(
  handler: (req: RecordedRequest) => Response | Promise<Response>,
) {
  const requests: RecordedRequest[] = [];
  const fetchSpy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);
      const rawBody =
        typeof init?.body === "string" && init.body.length > 0
          ? JSON.parse(init.body)
          : undefined;
      const recorded: RecordedRequest = {
        url,
        method,
        contentType: headers.get("Content-Type"),
        body: rawBody,
      };
      requests.push(recorded);
      return handler(recorded);
    });
  return { requests, fetchSpy };
}

describe("M5 final contract validation & overlap helpers", () => {
  it("strips only one trailing dot and preserves www.", () => {
    expect(normalizeDomainInput("  YouTube.COM.  ")).toBe("youtube.com");
    expect(normalizeDomainInput("WWW.Example.Org.")).toBe("www.example.org");
    expect(normalizeDomainInput("example.com..")).toBe("example.com.");
  });

  it("normalizes Unicode IDNs to punycode and detects Unicode/punycode duplicates", () => {
    expect(normalizeDomainInput("  faß.de.  ")).toBe("xn--fa-hia.de");
    expect(normalizeDomainInput("  Bücher.Example.  ")).toBe(
      "xn--bcher-kva.example",
    );
    expect(normalizeDomainInput("XN--BCHER-KVA.EXAMPLE")).toBe(
      "xn--bcher-kva.example",
    );
    expect(normalizeDomainInput("βόλος.example")).toBe(
      "xn--nxasmm1c.example",
    );

    const parsed = parseDomainsInput(
      "Bücher.Example, xn--bcher-kva.example, WWW.Example.Org.",
    );
    expect(parsed.domains).toEqual([
      "xn--bcher-kva.example",
      "www.example.org",
    ]);
    expect(parsed.deduplicatedCount).toBe(1);
    expect(parsed.invalidEntries).toEqual([]);
  });

  it("rejects malformed IDNs and preserves existing invalid-domain rejection", () => {
    for (const domain of [
      "ex ample.example",
      "-bad.example",
      "bad-.example",
      "bad..example",
      "bad%2eexample",
      "http://bücher.example",
      "bücher.example:443",
      "127.0.0.1",
      "localhost",
      "*.bücher.example",
    ]) {
      expect(isValidDomain(normalizeDomainInput(domain))).toBe(false);
    }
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

  it("matches exact domain or subdomain only (never parent or suffix collision)", () => {
    expect(isDomainCoveredBy("youtube.com", ["youtube.com"])).toBe(true);
    expect(isDomainCoveredBy("m.youtube.com", ["youtube.com"])).toBe(true);
    expect(isDomainCoveredBy("notyoutube.com", ["youtube.com"])).toBe(false);
    expect(isDomainCoveredBy("youtube.com.evil.example", ["youtube.com"])).toBe(
      false,
    );
    expect(isDomainCoveredBy("youtube.com", ["m.youtube.com"])).toBe(false);
  });

  it("evaluates override liveness strictly as now < expires_at", () => {
    const ov = makeOverride({ expires_at: "2026-12-23T02:15:00Z" });
    expect(isOverrideLive(ov, Date.parse("2026-12-23T02:14:59Z"))).toBe(true);
    expect(isOverrideLive(ov, Date.parse("2026-12-23T02:15:00Z"))).toBe(false);
    expect(isOverrideLive(ov, Date.parse("2026-12-23T02:15:01Z"))).toBe(false);
  });

  it("validates override subdomains, parent rejection, reason length, and 5/15/30 durations", () => {
    expect(
      validateOverrideForm(
        { domain: "m.youtube.com.", reason: " Lecture ", durationMinutes: "15" },
        ["youtube.com"],
        4,
      ).payload,
    ).toEqual({
      revision: 4,
      domain: "m.youtube.com",
      reason: "Lecture",
      duration_minutes: 15,
    });

    expect(
      validateOverrideForm(
        { domain: "youtube.com", reason: "x".repeat(501), durationMinutes: "10" },
        ["m.youtube.com"],
        4,
      ).errors,
    ).toEqual({
      domain:
        "Domain must match or be a subdomain of a domain blocked by this policy.",
      reason: "Reason must be 500 characters or fewer.",
      durationMinutes: "Select 5, 15, or 30 minutes.",
    });
  });

  it("builds minimal PATCH payload with revision and detects rule vs metadata edits", () => {
    expect(
      doesEditChangeRule(ACTIVE_FOCUS, {
        name: "Renamed",
        ruleType: "block_domains",
        domainsText: "youtube.com\nx.com",
        description: "Updated note",
      }),
    ).toBe(false);

    const patch = validatePolicyForm(
      {
        name: "Renamed",
        ruleType: "block_domains",
        domainsText: "youtube.com\nx.com",
        description: "Core distraction rule",
      },
      { mode: "edit", initialPolicy: ACTIVE_FOCUS },
    );
    expect(patch.updatePayload).toEqual({
      revision: 4,
      name: "Renamed",
    });

    const ruleEdit = validatePolicyForm(
      {
        name: ACTIVE_FOCUS.name,
        ruleType: "block_domains",
        domainsText: "x.com",
        description: ACTIVE_FOCUS.description ?? "",
      },
      { mode: "edit", initialPolicy: ACTIVE_FOCUS },
    );
    expect(ruleEdit.updatePayload).toEqual({
      revision: 4,
      rule_config: { domains: ["x.com"] },
    });
  });

  it("detects blocking, overridden, and subdomain overlaps across other active policies", () => {
    const now = Date.parse("2026-12-23T02:05:00Z");
    const otherBlocking = makePolicy({
      id: "b1",
      name: "Policy B",
      status: "active",
      rule_config: { domains: ["youtube.com"] },
    });
    const otherOverridden = makePolicy({
      id: "c1",
      name: "Policy C",
      status: "active",
      rule_config: { domains: ["youtube.com"] },
      active_overrides: [
        makeOverride({ domain: "youtube.com", expires_at: "2026-12-23T02:20:00Z" }),
      ],
    });
    const otherSubdomain = makePolicy({
      id: "d1",
      name: "Policy D",
      status: "active",
      rule_config: { domains: ["m.youtube.com"] },
    });
    const otherPaused = makePolicy({
      id: "e1",
      name: "Policy E",
      status: "paused",
      rule_config: { domains: ["youtube.com"] },
    });

    const overlaps = findOverlappingActivePolicies(
      ACTIVE_FOCUS.id,
      "youtube.com",
      [ACTIVE_FOCUS, otherBlocking, otherOverridden, otherSubdomain, otherPaused],
      now,
    );

    expect(overlaps.map((item) => [item.policy.name, item.kind])).toEqual([
      ["Policy B", "blocking"],
      ["Policy C", "overridden"],
      ["Policy D", "subdomain"],
    ]);
  });

  it("handles exact and subdomain overlap states, expiry, and independent policy blocks", () => {
    const now = Date.parse("2026-12-23T02:05:00Z");
    const exactBlocking = makePolicy({
      id: "exact-block",
      name: "Exact Block",
      status: "active",
      rule_config: { domains: ["youtube.com"] },
    });
    const exactOverridden = makePolicy({
      id: "exact-overridden",
      name: "Exact Overridden",
      status: "active",
      rule_config: { domains: ["youtube.com"] },
      active_overrides: [
        makeOverride({
          domain: "youtube.com",
          expires_at: "2026-12-23T02:20:00Z",
        }),
      ],
    });
    const subdomainBlocking = makePolicy({
      id: "sub-block",
      name: "Subdomain Block",
      status: "active",
      rule_config: { domains: ["m.youtube.com"] },
    });
    const subdomainOverridden = makePolicy({
      id: "sub-overridden",
      name: "Subdomain Overridden",
      status: "active",
      rule_config: { domains: ["m.youtube.com"] },
      active_overrides: [
        makeOverride({
          domain: "youtube.com",
          expires_at: "2026-12-23T02:25:00Z",
        }),
      ],
    });
    const expiredOverride = makePolicy({
      id: "expired",
      name: "Expired Override",
      status: "active",
      rule_config: { domains: ["youtube.com"] },
      active_overrides: [
        makeOverride({
          domain: "youtube.com",
          expires_at: "2026-12-23T02:04:59Z",
        }),
      ],
    });

    expect(
      findOverlappingActivePolicies(
        ACTIVE_FOCUS.id,
        "youtube.com",
        [exactBlocking],
        now,
      ).map((item) => item.kind),
    ).toEqual(["blocking"]);
    expect(
      findOverlappingActivePolicies(
        ACTIVE_FOCUS.id,
        "youtube.com",
        [exactOverridden],
        now,
      ).map((item) => [item.kind, item.matchingOverrideExpiresAt]),
    ).toEqual([["overridden", "2026-12-23T02:20:00Z"]]);
    expect(
      findOverlappingActivePolicies(
        ACTIVE_FOCUS.id,
        "youtube.com",
        [subdomainBlocking],
        now,
      ).map((item) => [item.kind, item.subdomains]),
    ).toEqual([["subdomain", ["m.youtube.com"]]]);
    expect(
      findOverlappingActivePolicies(
        ACTIVE_FOCUS.id,
        "youtube.com",
        [subdomainOverridden],
        now,
      ).map((item) => [item.kind, item.subdomains, item.matchingOverrideExpiresAt]),
    ).toEqual([
      ["overridden", ["m.youtube.com"], "2026-12-23T02:25:00Z"],
    ]);
    expect(
      findOverlappingActivePolicies(
        ACTIVE_FOCUS.id,
        "youtube.com",
        [expiredOverride],
        now,
      ).map((item) => item.kind),
    ).toEqual(["blocking"]);
    expect(
      findOverlappingActivePolicies(
        ACTIVE_FOCUS.id,
        "youtube.com",
        [exactOverridden, exactBlocking],
        now,
      ).map((item) => [item.policy.name, item.kind]),
    ).toEqual([
      ["Exact Overridden", "overridden"],
      ["Exact Block", "blocking"],
    ]);
  });
});

describe("PoliciesPage real API integration (mocked HTTP)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("calls documented policy endpoints with JSON headers and revision propagation across full lifecycle", async () => {
    let store: PolicyRecord[] = [AI_DRAFT];
    const { requests } = installFetchMock((req) => {
      if (req.method === "GET" && req.url.startsWith(`${env.apiBaseUrl}/policies?`)) {
        const parsedUrl = new URL(req.url);
        const status = parsedUrl.searchParams.get("status");
        const filtered = status
          ? store.filter((p) => p.status === status)
          : store;
        return jsonResponse({
          data: filtered,
          meta: { limit: 50, offset: 0, total: filtered.length },
        });
      }
      if (req.method === "POST" && req.url === `${env.apiBaseUrl}/policies`) {
        const body = req.body as {
          name: string;
          rule_type: "block_domains";
          rule_config: { domains: string[] };
          description: string | null;
        };
        const created = makePolicy({
          id: "99999999-9999-4999-8999-999999999999",
          name: body.name,
          description: body.description,
          rule_type: body.rule_type,
          rule_config: body.rule_config,
          revision: 1,
          status: "draft",
        });
        store = [created, ...store];
        return jsonResponse({ data: created }, 201);
      }
      const match = req.url.match(
        new RegExp(`^${env.apiBaseUrl}/policies/([^/]+)(?:/(approve|pause|resume))?$`),
      );
      if (match) {
        const [, id, action] = match;
        const policy = store.find((p) => p.id === id);
        if (!policy) {
          return jsonResponse(
            { error: { code: "NOT_FOUND", message: "Policy not found." } },
            404,
          );
        }
        if (req.method === "GET") {
          return jsonResponse({ data: policy });
        }
        if (req.method === "POST" && action === "approve") {
          const next = {
            ...policy,
            status: "active" as const,
            approved_at: "2026-12-23T02:00:00Z",
            revision: policy.revision + 1,
          };
          store = store.map((p) => (p.id === id ? next : p));
          return jsonResponse({ data: next });
        }
        if (req.method === "POST" && action === "pause") {
          const next = {
            ...policy,
            status: "paused" as const,
            revision: policy.revision + 1,
          };
          store = store.map((p) => (p.id === id ? next : p));
          return jsonResponse({ data: next });
        }
        if (req.method === "POST" && action === "resume") {
          const next = {
            ...policy,
            status: "active" as const,
            revision: policy.revision + 1,
          };
          store = store.map((p) => (p.id === id ? next : p));
          return jsonResponse({ data: next });
        }
      }
      throw new Error(`Unexpected request: ${req.method} ${req.url}`);
    });

    renderPoliciesRoute();

    // Discloses active != proof of enforcement and omits unsupported features
    expect(
      await screen.findByText(/cannot confirm whether the extension has synced/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Audit Events" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Evaluation" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();

    // Create draft
    expect(
      await screen.findByText("Suggested anime rule"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "New Draft Policy" }));
    fireEvent.change(screen.getByLabelText("Policy Name"), {
      target: { value: "Focus" },
    });
    fireEvent.change(screen.getByLabelText("Blocked Domains"), {
      target: { value: "YouTube.com.\nx.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Draft" }));

    expect(
      await screen.findByText(
        "Draft policy created (not enforced until approved).",
      ),
    ).toBeInTheDocument();

    const createReq = requests.find((r) => r.method === "POST" && r.url.endsWith("/policies"));
    expect(createReq?.contentType).toBe("application/json");
    expect(createReq?.body).toEqual({
      name: "Focus",
      description: null,
      rule_type: "block_domains",
      rule_config: { domains: ["youtube.com", "x.com"] },
    });

    // Approve (rev 1 -> 2)
    fireEvent.click(screen.getByRole("button", { name: "Approve & Activate" }));
    fireEvent.click(
      within(
        screen.getByRole("alertdialog", { name: "Confirm policy approval" }),
      ).getByRole("button", { name: "Confirm Approval" }),
    );
    expect(
      await screen.findByText(
        "Policy approved and offered to the browser extension.",
      ),
    ).toBeInTheDocument();

    // Pause (rev 2 -> 3)
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(await screen.findByText("Policy paused.")).toBeInTheDocument();

    // Resume (rev 3 -> 4)
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(
      await screen.findByText(
        "Policy resumed and offered to the browser extension.",
      ),
    ).toBeInTheDocument();

    const transitions = requests.filter((r) =>
      /\/(approve|pause|resume)$/.test(r.url),
    );
    expect(
      transitions.map((r) => [
        r.method,
        r.url.replace(env.apiBaseUrl, ""),
        r.contentType,
        r.body,
      ]),
    ).toEqual([
      [
        "POST",
        "/policies/99999999-9999-4999-8999-999999999999/approve",
        "application/json",
        { revision: 1 },
      ],
      [
        "POST",
        "/policies/99999999-9999-4999-8999-999999999999/pause",
        "application/json",
        { revision: 2 },
      ],
      [
        "POST",
        "/policies/99999999-9999-4999-8999-999999999999/resume",
        "application/json",
        { revision: 3 },
      ],
    ]);

    // AI-created policy shows explicit approval warning
    fireEvent.click(
      screen.getByRole("button", { name: /Suggested anime rule/i }),
    );
    expect(
      await screen.findByText(/requires explicit user approval/i),
    ).toBeInTheDocument();
  });

  it("handles override create, overlap warning, pause confirmation, and early termination with exact endpoints", async () => {
    const createdOverride = makeOverride({
      id: "oooo1111-1111-4111-8111-111111111111",
      domain: "m.youtube.com",
      reason: "Lecture video",
      duration_minutes: 15,
      created_at: new Date(Date.now()).toISOString(),
      expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    });
    let focusPolicy: PolicyRecord = { ...ACTIVE_FOCUS, active_overrides: [] };

    const { requests } = installFetchMock((req) => {
      if (req.method === "GET" && req.url.startsWith(`${env.apiBaseUrl}/policies?`)) {
        return jsonResponse({
          data: [focusPolicy, ACTIVE_SECONDARY],
          meta: { limit: 50, offset: 0, total: 2 },
        });
      }
      if (req.method === "GET" && req.url === `${env.apiBaseUrl}/policies/${focusPolicy.id}`) {
        return jsonResponse({ data: focusPolicy });
      }
      if (
        req.method === "POST" &&
        req.url === `${env.apiBaseUrl}/policies/${focusPolicy.id}/overrides`
      ) {
        focusPolicy = {
          ...focusPolicy,
          revision: focusPolicy.revision + 1,
          active_overrides: [createdOverride],
        };
        return jsonResponse({ data: focusPolicy }, 201);
      }
      if (
        req.method === "POST" &&
        req.url ===
          `${env.apiBaseUrl}/policies/${focusPolicy.id}/overrides/${createdOverride.id}/end`
      ) {
        focusPolicy = {
          ...focusPolicy,
          revision: focusPolicy.revision + 1,
          active_overrides: [],
        };
        return jsonResponse({ data: focusPolicy });
      }
      throw new Error(`Unexpected request: ${req.method} ${req.url}`);
    });

    renderPoliciesRoute();

    fireEvent.click(await screen.findByRole("button", { name: /^Focus\b/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Add Override" }));

    const form = screen.getByRole("form", { name: "Temporary domain override" });
    fireEvent.change(within(form).getByLabelText("Domain or covered subdomain"), {
      target: { value: "m.youtube.com" },
    });

    // Overlap warning because ACTIVE_SECONDARY also blocks youtube.com
    expect(
      await within(form).findByText(/also blocks/i),
    ).toBeInTheDocument();
    expect(
      within(form).getAllByText("Evening Block").length,
    ).toBeGreaterThanOrEqual(1);

    fireEvent.change(within(form).getByLabelText("Reason (required)"), {
      target: { value: "Lecture video" },
    });
    fireEvent.click(
      within(form).getByRole("button", { name: "Create Override" }),
    );

    expect(
      await screen.findByText("Override created for m.youtube.com (15 min)."),
    ).toBeInTheDocument();
    expect(screen.getByText("Active overrides (1)")).toBeInTheDocument();
    expect(screen.getByText("Reason: Lecture video")).toBeInTheDocument();

    // Pausing while override is active warns before ending overrides
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    const pauseDialog = screen.getByRole("alertdialog", {
      name: "Confirm pausing policy",
    });
    expect(
      within(pauseDialog).getByText(/Resuming later will not revive them/i),
    ).toBeInTheDocument();
    fireEvent.click(within(pauseDialog).getByRole("button", { name: "Cancel" }));

    // Early termination
    fireEvent.click(
      screen.getByRole("button", { name: "End override for m.youtube.com" }),
    );
    expect(
      await screen.findByText("Override ended for m.youtube.com."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Active overrides (1)")).toBeNull();

    const overrideCreateReq = requests.find((r) =>
      r.url.endsWith(`/policies/${ACTIVE_FOCUS.id}/overrides`),
    );
    expect(overrideCreateReq?.contentType).toBe("application/json");
    expect(overrideCreateReq?.body).toEqual({
      revision: 4,
      domain: "m.youtube.com",
      reason: "Lecture video",
      duration_minutes: 15,
    });

    const overrideEndReq = requests.find((r) =>
      r.url.endsWith(
        `/policies/${ACTIVE_FOCUS.id}/overrides/${createdOverride.id}/end`,
      ),
    );
    expect(overrideEndReq?.contentType).toBe("application/json");
    expect(overrideEndReq?.body).toEqual({ revision: 5 });
  });

  it("refetches the policy automatically when an active override expires", async () => {
    const shortExpiryMs = Date.now() + 2000;
    const expiringOverride = makeOverride({
      id: "eeee1111-1111-4111-8111-111111111111",
      domain: "youtube.com",
      reason: "Quick check",
      duration_minutes: 5,
      created_at: new Date(Date.now() - 1000).toISOString(),
      expires_at: new Date(shortExpiryMs).toISOString(),
    });
    let detailFetches = 0;

    installFetchMock((req) => {
      const livePolicy: PolicyRecord = {
        ...ACTIVE_FOCUS,
        active_overrides: Date.now() < shortExpiryMs ? [expiringOverride] : [],
      };
      if (req.method === "GET" && req.url.startsWith(`${env.apiBaseUrl}/policies?`)) {
        return jsonResponse({
          data: [livePolicy],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      if (req.method === "GET" && req.url === `${env.apiBaseUrl}/policies/${ACTIVE_FOCUS.id}`) {
        detailFetches += 1;
        return jsonResponse({ data: livePolicy });
      }
      throw new Error(`Unexpected request: ${req.method} ${req.url}`);
    });

    renderPoliciesRoute();

    fireEvent.click(await screen.findByRole("button", { name: /^Focus\b/i }));
    expect(await screen.findByText("Active overrides (1)")).toBeInTheDocument();

    await waitFor(
      () => {
        expect(detailFetches).toBeGreaterThanOrEqual(2);
        expect(screen.queryByText("Active overrides (1)")).toBeNull();
      },
      { timeout: 3500 },
    );
  });

  it("warns about resetting approval and ending overrides on rule edit, and keeps status on metadata edit", async () => {
    let policy: PolicyRecord = {
      ...ACTIVE_FOCUS,
      active_overrides: [
        makeOverride({
          expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
        }),
      ],
    };

    const { requests } = installFetchMock((req) => {
      if (req.method === "GET" && req.url.startsWith(`${env.apiBaseUrl}/policies?`)) {
        return jsonResponse({
          data: [policy],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      if (req.method === "GET" && req.url === `${env.apiBaseUrl}/policies/${policy.id}`) {
        return jsonResponse({ data: policy });
      }
      if (req.method === "PATCH" && req.url === `${env.apiBaseUrl}/policies/${policy.id}`) {
        const body = req.body as {
          revision: number;
          name?: string;
          rule_config?: { domains: string[] };
        };
        if (body.rule_config) {
          policy = {
            ...policy,
            rule_config: body.rule_config,
            status: "draft",
            approved_at: null,
            active_overrides: [],
            revision: policy.revision + 1,
          };
        } else if (body.name) {
          policy = {
            ...policy,
            name: body.name,
            revision: policy.revision + 1,
          };
        }
        return jsonResponse({ data: policy });
      }
      throw new Error(`Unexpected request: ${req.method} ${req.url}`);
    });

    renderPoliciesRoute();

    fireEvent.click(await screen.findByRole("button", { name: /^Focus\b/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));

    // Metadata-only edit preserves status and overrides
    fireEvent.change(screen.getByLabelText("Policy Name"), {
      target: { value: "Focus v2" },
    });
    expect(screen.getByText(/preserves its approval and active overrides/i)).toBeInTheDocument();
    expect(screen.queryByText(/Rule change resets approval/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByText("Policy updated.")).toBeInTheDocument();

    // Rule edit warns about returning to draft AND ending active overrides
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Blocked Domains"), {
      target: { value: "x.com" },
    });
    expect(screen.getByText(/Rule change resets approval/i)).toBeInTheDocument();
    expect(
      screen.getByText(/1 active override will also end/i),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Save & Return to Draft" }),
    );

    expect(
      await screen.findByText(
        "Rule updated. Policy returned to draft (not enforced) until re-approved.",
      ),
    ).toBeInTheDocument();

    const patches = requests.filter((r) => r.method === "PATCH");
    expect(patches.map((r) => [r.contentType, r.body])).toEqual([
      ["application/json", { revision: 4, name: "Focus v2" }],
      ["application/json", { revision: 5, rule_config: { domains: ["x.com"] } }],
    ]);
  });

  it("shows paused-policy draft-reset warning when rule domains change", async () => {
    installFetchMock((req) => {
      if (req.method === "GET" && req.url.startsWith(`${env.apiBaseUrl}/policies?`)) {
        return jsonResponse({
          data: [PAUSED_POLICY],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      if (req.method === "GET" && req.url === `${env.apiBaseUrl}/policies/${PAUSED_POLICY.id}`) {
        return jsonResponse({ data: PAUSED_POLICY });
      }
      throw new Error(`Unexpected request: ${req.method} ${req.url}`);
    });

    renderPoliciesRoute();

    fireEvent.click(await screen.findByRole("button", { name: /Art study rule/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Blocked Domains"), {
      target: { value: "pinterest.com\ndeviantart.com" },
    });

    expect(
      screen.getByText(/on a paused policy returns it to/i),
    ).toBeInTheDocument();
  });

  it("recovers from 409 CONFLICT in detail and edit views via Reload Latest Policy", async () => {
    let remote = { ...ACTIVE_FOCUS };
    let firstPause = true;

    installFetchMock((req) => {
      if (req.method === "GET" && req.url.startsWith(`${env.apiBaseUrl}/policies?`)) {
        return jsonResponse({
          data: [remote],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      if (req.method === "GET" && req.url === `${env.apiBaseUrl}/policies/${remote.id}`) {
        return jsonResponse({ data: remote });
      }
      if (req.method === "POST" && req.url === `${env.apiBaseUrl}/policies/${remote.id}/pause`) {
        if (firstPause) {
          firstPause = false;
          remote = { ...remote, revision: 6, name: "Focus (updated elsewhere)" };
          return jsonResponse(
            {
              error: {
                code: "CONFLICT",
                message:
                  "The policy was changed since this revision. Reload it and try again.",
              },
            },
            409,
          );
        }
        return jsonResponse({ data: remote });
      }
      if (req.method === "PATCH" && req.url === `${env.apiBaseUrl}/policies/${remote.id}`) {
        remote = { ...remote, revision: 8, name: "Focus (rev 8)" };
        return jsonResponse(
          {
            error: {
              code: "CONFLICT",
              message: "Stale revision on edit.",
            },
          },
          409,
        );
      }
      throw new Error(`Unexpected request: ${req.method} ${req.url}`);
    });

    renderPoliciesRoute();

    fireEvent.click(await screen.findByRole("button", { name: /^Focus\b/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Pause" }));

    expect(await screen.findByText("Conflict (409)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload Latest Policy" }));
    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "Focus (updated elsewhere)",
      }),
    ).toBeInTheDocument();

    // Edit conflict recovery
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Policy Name"), {
      target: { value: "My edit" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(await screen.findByText("Revision conflict (409)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload Latest Policy" }));
    expect(await screen.findByDisplayValue("Focus (rev 8)")).toBeInTheDocument();
  });

  it("displays 422 VALIDATION_ERROR details and supports retry on list failure", async () => {
    let listAttempt = 0;

    installFetchMock((req) => {
      if (req.method === "GET" && req.url.startsWith(`${env.apiBaseUrl}/policies?`)) {
        const parsed = new URL(req.url);
        if (!parsed.searchParams.get("status")) {
          listAttempt += 1;
          if (listAttempt === 1) {
            return jsonResponse(
              {
                error: {
                  code: "VALIDATION_ERROR",
                  message: "The request is invalid.",
                  details: [{ field: "limit", issue: "Must be between 1 and 100." }],
                },
              },
              422,
            );
          }
        }
        return jsonResponse({
          data: [ACTIVE_FOCUS],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      throw new Error(`Unexpected request: ${req.method} ${req.url}`);
    });

    renderPoliciesRoute();

    expect(await screen.findByText("The request is invalid.")).toBeInTheDocument();
    expect(screen.getByText("limit: Must be between 1 and 100.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: /^Focus\b/i })).toBeInTheDocument();
  });

  it("warns when overlap check is incomplete because active policies exceed loaded limit", async () => {
    installFetchMock((req) => {
      if (req.method === "GET" && req.url.startsWith(`${env.apiBaseUrl}/policies?`)) {
        const parsed = new URL(req.url);
        const total = parsed.searchParams.get("status") === "active" ? 105 : 1;
        return jsonResponse({
          data: [ACTIVE_FOCUS],
          meta: { limit: 100, offset: 0, total },
        });
      }
      if (req.method === "GET" && req.url === `${env.apiBaseUrl}/policies/${ACTIVE_FOCUS.id}`) {
        return jsonResponse({ data: ACTIVE_FOCUS });
      }
      throw new Error(`Unexpected request: ${req.method} ${req.url}`);
    });

    renderPoliciesRoute();

    fireEvent.click(await screen.findByRole("button", { name: /^Focus\b/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Add Override" }));

    expect(
      await screen.findByText(/Could not verify all active policies for domain overlap/i),
    ).toBeInTheDocument();
  });

  it("suppresses duplicate expiry refreshes within the same revision and expiry timestamp", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let detailFetches = 0;
    const soonOverride = makeOverride({
      expires_at: new Date(Date.now() + 200).toISOString(),
    });
    const stuckPolicy: PolicyRecord = {
      ...ACTIVE_FOCUS,
      active_overrides: [soonOverride],
    };

    installFetchMock((req) => {
      if (req.method === "GET" && req.url.startsWith(`${env.apiBaseUrl}/policies?`)) {
        return jsonResponse({
          data: [stuckPolicy],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      if (req.method === "GET" && req.url === `${env.apiBaseUrl}/policies/${ACTIVE_FOCUS.id}`) {
        detailFetches += 1;
        return jsonResponse({ data: stuckPolicy });
      }
      throw new Error(`Unexpected request: ${req.method} ${req.url}`);
    });

    renderPoliciesRoute();
    fireEvent.click(await screen.findByRole("button", { name: /^Focus\b/i }));
    await screen.findByText("Active overrides (1)");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });

    expect(detailFetches).toBe(2);
  });
});
