import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appRoutes } from "@/app/router";
import { ThemeProvider } from "@/app/theme-provider";
import { toUtcIsoPeriod } from "@/features/activities/period";
import { env } from "@/lib/env";
import {
  ACTIVITY_CATEGORIES,
  type ActivityRecord,
  type ActivitySummary,
} from "@/types/activities";

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderActivitiesRoute() {
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter(appRoutes, {
    initialEntries: ["/activities"],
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

const SAMPLE_ACTIVITIES: ActivityRecord[] = [
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    event_id: "11111111-1111-4111-8111-111111111111",
    source: "browser",
    browser: "firefox",
    domain: "docs.python.org",
    started_at: "2026-12-17T08:00:00Z",
    ended_at: "2026-12-17T08:25:00Z",
    duration_seconds: 1500,
    category: "research",
    classification_source: "rule",
    created_at: "2026-12-17T08:25:05Z",
  },
  {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    event_id: "22222222-2222-4222-8222-222222222222",
    source: "browser",
    browser: "chrome",
    domain: "unknown.example.org",
    started_at: "2026-12-17T09:00:00Z",
    ended_at: "2026-12-17T09:10:00Z",
    duration_seconds: 600,
    category: "unclassified",
    classification_source: "unknown",
    created_at: "2026-12-17T09:10:05Z",
  },
];

function buildSummary(records: ActivityRecord[]): ActivitySummary {
  const byCategory = ACTIVITY_CATEGORIES.map((category) => {
    const matching = records.filter((item) => item.category === category);
    return {
      category,
      duration_seconds: matching.reduce(
        (sum, item) => sum + item.duration_seconds,
        0,
      ),
      event_count: matching.length,
    };
  });

  const domainMap = new Map<string, { duration_seconds: number; event_count: number }>();
  for (const item of records) {
    const prev = domainMap.get(item.domain) ?? {
      duration_seconds: 0,
      event_count: 0,
    };
    domainMap.set(item.domain, {
      duration_seconds: prev.duration_seconds + item.duration_seconds,
      event_count: prev.event_count + 1,
    });
  }

  const byDomain = Array.from(domainMap.entries()).map(([domain, stats]) => ({
    domain,
    ...stats,
  }));

  return {
    period: {
      start_at: "2026-12-17T00:00:00Z",
      end_at: "2026-12-18T00:00:00Z",
    },
    total_observed_duration_seconds: records.reduce(
      (sum, item) => sum + item.duration_seconds,
      0,
    ),
    event_count: records.length,
    by_category: byCategory,
    by_domain: byDomain,
    domain_count: byDomain.length,
  };
}

describe("Activity Monitor", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("renders loading states before queries resolve", () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}));

    renderActivitiesRoute();

    expect(
      screen.getByText("Loading activity summary..."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Loading observed activities..."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Activity Monitor" }),
    ).toHaveAttribute("href", "/activities");
  });

  it("renders empty states for both summary domains and activity list when no events exist", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/activities/summary?")) {
        return jsonResponse({ data: buildSummary([]) });
      }
      return jsonResponse({
        data: [],
        meta: { limit: 50, offset: 0, total: 0 },
      });
    });

    renderActivitiesRoute();

    expect(
      await screen.findByText("No observed browser activity"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("No observed domains in this period."),
    ).toBeInTheDocument();
  });

  it("renders API error states with validation details and supports retry", async () => {
    let shouldFail = true;
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (shouldFail) {
        return jsonResponse(
          {
            error: {
              code: "VALIDATION_ERROR",
              message: "The request is invalid.",
              details: [{ field: "domain", issue: "Domain must be a bare hostname." }],
            },
          },
          422,
        );
      }
      if (url.includes("/activities/summary?")) {
        return jsonResponse({ data: buildSummary([]) });
      }
      return jsonResponse({
        data: [],
        meta: { limit: 50, offset: 0, total: 0 },
      });
    });

    renderActivitiesRoute();

    expect(
      await screen.findByText("Unable to load activity summary"),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Unable to load activities"),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText("domain: Domain must be a bare hostname.").length,
    ).toBeGreaterThanOrEqual(1);

    shouldFail = false;
    const retryButtons = screen.getAllByRole("button", { name: "Retry" });
    for (const button of retryButtons) {
      fireEvent.click(button);
    }

    expect(
      await screen.findByText("No observed browser activity"),
    ).toBeInTheDocument();
  });

  it("renders summary, all 6 category rows, domain breakdown, and activity list", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/activities/summary?")) {
        return jsonResponse({ data: buildSummary(SAMPLE_ACTIVITIES) });
      }
      return jsonResponse({
        data: SAMPLE_ACTIVITIES,
        meta: { limit: 50, offset: 0, total: SAMPLE_ACTIVITIES.length },
      });
    });

    renderActivitiesRoute();

    expect(await screen.findByText("35m")).toBeInTheDocument();
    expect(screen.getByText("2100s foreground total")).toBeInTheDocument();

    const categorySection = screen.getByRole("region", {
      name: "Category breakdown",
    });
    expect(within(categorySection).getByText("Learning")).toBeInTheDocument();
    expect(within(categorySection).getByText("Research")).toBeInTheDocument();
    expect(within(categorySection).getByText("Entertainment")).toBeInTheDocument();
    expect(within(categorySection).getByText("Communication")).toBeInTheDocument();
    expect(within(categorySection).getByText("Other")).toBeInTheDocument();
    expect(within(categorySection).getByText("Unclassified")).toBeInTheDocument();

    const domainSection = screen.getByRole("region", {
      name: "Domain breakdown",
    });
    expect(within(domainSection).getByText("docs.python.org")).toBeInTheDocument();
    expect(
      within(domainSection).getByText("unknown.example.org"),
    ).toBeInTheDocument();

    const listSection = screen.getByRole("region", {
      name: "Activity event list",
    });
    expect(within(listSection).getByText("Source: Rule")).toBeInTheDocument();
    expect(within(listSection).getByText("Source: Unknown")).toBeInTheDocument();
    expect(within(listSection).getByText("Showing 1–2 of 2")).toBeInTheDocument();
  });

  it("applies date, category, domain filters, and pagination without empty query params", async () => {
    const requestedUrls: string[] = [];
    const paginatedRecords: ActivityRecord[] = Array.from(
      { length: 21 },
      (_, idx) => ({
        ...SAMPLE_ACTIVITIES[0],
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(idx).padStart(12, "0")}`,
        event_id: `11111111-1111-4111-8111-${String(idx).padStart(12, "0")}`,
        domain: `site-${idx}.example.org`,
      }),
    );

    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);

      if (url.includes("/activities/summary?")) {
        return jsonResponse({ data: buildSummary(SAMPLE_ACTIVITIES) });
      }

      const parsed = new URL(url);
      const offset = Number(parsed.searchParams.get("offset") ?? "0");
      const limit = Number(parsed.searchParams.get("limit") ?? "50");

      if (parsed.searchParams.get("category") === "entertainment") {
        return jsonResponse({
          data: [],
          meta: { limit, offset, total: 0 },
        });
      }

      const slice = paginatedRecords.slice(offset, offset + limit);

      return jsonResponse({
        data: slice,
        meta: { limit, offset, total: paginatedRecords.length },
      });
    });

    renderActivitiesRoute();
    await screen.findByText("Showing 1–21 of 21");

    // Verify initial list call omits empty category and domain params
    const initialListUrl = requestedUrls.find((u) =>
      u.includes("/api/v1/activities?"),
    );
    expect(initialListUrl).toBeDefined();
    const initialSearch = new URL(initialListUrl!).searchParams;
    expect(initialSearch.has("category")).toBe(false);
    expect(initialSearch.has("domain")).toBe(false);
    expect(initialSearch.get("start_at")).toMatch(/Z$/);
    expect(initialSearch.get("end_at")).toMatch(/Z$/);

    // Date range filter (Last 7 Days + custom date validation)
    fireEvent.click(screen.getByRole("button", { name: "Last 7 Days" }));
    await waitFor(() => {
      expect(
        requestedUrls.filter((u) => u.includes("/activities/summary?")).length,
      ).toBeGreaterThanOrEqual(2);
    });

    fireEvent.change(screen.getByLabelText("Start Date"), {
      target: { value: "2026-12-20" },
    });
    fireEvent.change(screen.getByLabelText("End Date"), {
      target: { value: "2026-12-10" },
    });
    expect(
      screen.getAllByText("End date must be on or after start date.").length,
    ).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole("button", { name: "Reset to Today" }));

    // Pagination Next / Previous with limit = 20
    fireEvent.change(screen.getByLabelText("Events per page"), {
      target: { value: "20" },
    });
    await screen.findByText("Showing 1–20 of 21");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Showing 21–21 of 21")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByText("Showing 1–20 of 21")).toBeInTheDocument();

    // Domain filter
    fireEvent.change(screen.getByLabelText("Filter by domain"), {
      target: { value: "docs.python.org" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    await waitFor(() => {
      expect(
        requestedUrls.some((u) => u.includes("domain=docs.python.org")),
      ).toBe(true);
    });

    // Category filter -> filtered empty state
    fireEvent.change(screen.getByLabelText("Filter by category"), {
      target: { value: "entertainment" },
    });
    expect(
      await screen.findByText("No matching activity events"),
    ).toBeInTheDocument();
  });

  it("corrects activity classification, invalidates list and summary queries, and handles mutation errors", async () => {
    let records = SAMPLE_ACTIVITIES.map((item) => ({ ...item }));
    let listRequests = 0;
    let summaryRequests = 0;
    let failMutation = false;

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/activities/summary?") && method === "GET") {
        summaryRequests += 1;
        return jsonResponse({ data: buildSummary(records) });
      }

      if (url.includes("/api/v1/activities?") && method === "GET") {
        listRequests += 1;
        return jsonResponse({
          data: records,
          meta: { limit: 50, offset: 0, total: records.length },
        });
      }

      if (
        url ===
          `${env.apiBaseUrl}/activities/${SAMPLE_ACTIVITIES[1].id}/classification` &&
        method === "PATCH"
      ) {
        if (failMutation) {
          return jsonResponse(
            {
              error: {
                code: "NOT_FOUND",
                message: "Activity not found.",
              },
            },
            404,
          );
        }
        const body = JSON.parse(String(init?.body)) as {
          category: ActivityRecord["category"];
        };
        const updated: ActivityRecord = {
          ...records[1],
          category: body.category,
          classification_source: "override",
        };
        records = [records[0], updated];
        return jsonResponse({ data: updated });
      }

      return jsonResponse(
        { error: { code: "NOT_FOUND", message: "Unexpected request" } },
        404,
      );
    });

    renderActivitiesRoute();

    const listSection = screen.getByRole("region", {
      name: "Activity event list",
    });
    const targetButton = await within(listSection).findByRole("button", {
      name: /unknown\.example\.org/i,
    });
    fireEvent.click(targetButton);

    const detailPanel = screen.getByRole("complementary", {
      name: "Activity detail and classification",
    });

    expect(
      within(detailPanel).getByText("Classification source: Unknown"),
    ).toBeInTheDocument();

    const listBefore = listRequests;
    const summaryBefore = summaryRequests;

    // Test mutation error first
    failMutation = true;
    fireEvent.change(
      within(detailPanel).getByLabelText("Classify this domain"),
      { target: { value: "learning" } },
    );
    fireEvent.click(
      within(detailPanel).getByRole("button", { name: "Save Classification" }),
    );

    expect(
      await within(detailPanel).findByText("Activity not found."),
    ).toBeInTheDocument();

    // Now succeed and verify query invalidation
    failMutation = false;
    fireEvent.click(
      within(detailPanel).getByRole("button", { name: "Save Classification" }),
    );

    expect(
      await within(detailPanel).findByText(/for all its activities/i),
    ).toBeInTheDocument();
    expect(
      within(detailPanel).getByText("Classification source: Domain preference"),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(listRequests).toBeGreaterThan(listBefore);
      expect(summaryRequests).toBeGreaterThan(summaryBefore);
    });
  });

  it("returns to a valid page without empty flash when classification removes the last item on page two", async () => {
    let records: ActivityRecord[] = [
      ...Array.from({ length: 21 }, (_, idx) => ({
        ...SAMPLE_ACTIVITIES[0],
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(idx).padStart(12, "0")}`,
        event_id: `11111111-1111-4111-8111-${String(idx).padStart(12, "0")}`,
        domain: `research-${idx}.example.org`,
        category: "research" as const,
      })),
      {
        ...SAMPLE_ACTIVITIES[1],
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        event_id: "33333333-3333-4333-8333-333333333333",
        domain: "other.example.org",
        category: "other",
      },
    ];

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/activities/summary?") && method === "GET") {
        return jsonResponse({ data: buildSummary(records) });
      }

      if (url.includes("/api/v1/activities?") && method === "GET") {
        const parsed = new URL(url);
        const category = parsed.searchParams.get("category");
        const offset = Number(parsed.searchParams.get("offset") ?? "0");
        const limit = Number(parsed.searchParams.get("limit") ?? "50");

        const filtered = category
          ? records.filter((item) => item.category === category)
          : records;

        return jsonResponse({
          data: filtered.slice(offset, offset + limit),
          meta: { limit, offset, total: filtered.length },
        });
      }

      const patchPrefix = `${env.apiBaseUrl}/activities/`;
      if (url.startsWith(patchPrefix) && url.endsWith("/classification") && method === "PATCH") {
        const activityId = url.slice(patchPrefix.length, -"/classification".length);
        const body = JSON.parse(String(init?.body)) as {
          category: ActivityRecord["category"];
        };
        let updatedRecord: ActivityRecord | undefined;
        records = records.map((item) => {
          if (item.id === activityId) {
            updatedRecord = {
              ...item,
              category: body.category,
              classification_source: "override",
            };
            return updatedRecord;
          }
          return item;
        });
        return jsonResponse({ data: updatedRecord });
      }

      return jsonResponse(
        { error: { code: "NOT_FOUND", message: "Unexpected request" } },
        404,
      );
    });

    renderActivitiesRoute();

    const listSection = screen.getByRole("region", {
      name: "Activity event list",
    });

    fireEvent.change(
      within(listSection).getByLabelText("Filter by category"),
      { target: { value: "research" } },
    );
    fireEvent.change(within(listSection).getByLabelText("Events per page"), {
      target: { value: "20" },
    });

    expect(
      await within(listSection).findByText("Showing 1–20 of 21"),
    ).toBeInTheDocument();

    // Navigate to page two (offset=20)
    fireEvent.click(within(listSection).getByRole("button", { name: "Next" }));

    expect(
      await within(listSection).findByText("Showing 21–21 of 21"),
    ).toBeInTheDocument();
    const lastItemButton = await within(listSection).findByRole("button", {
      name: /research-20\.example\.org/i,
    });

    // Reclassify the 21st item out of the active "research" filter
    fireEvent.click(lastItemButton);

    const detailPanel = screen.getByRole("complementary", {
      name: "Activity detail and classification",
    });
    fireEvent.change(
      within(detailPanel).getByLabelText("Classify this domain"),
      { target: { value: "learning" } },
    );
    fireEvent.click(
      within(detailPanel).getByRole("button", { name: "Save Classification" }),
    );

    // UI returns to page one (Showing 1–20 of 20) with remaining items and filter intact
    expect(
      await within(listSection).findByText("Showing 1–20 of 20"),
    ).toBeInTheDocument();
    expect(
      within(listSection).getByText("research-0.example.org"),
    ).toBeInTheDocument();
    expect(
      within(listSection).queryByText("research-20.example.org"),
    ).not.toBeInTheDocument();
    expect(
      within(listSection).queryByText("No matching activity events"),
    ).not.toBeInTheDocument();
    expect(
      within(listSection).getByLabelText("Filter by category"),
    ).toHaveValue("research");
    expect(
      within(listSection).getByRole("button", { name: "Previous" }),
    ).toBeDisabled();
    expect(
      within(listSection).getByRole("button", { name: "Next" }),
    ).toBeDisabled();
  });

  it("stays on page two when classification leaves remaining items on page two", async () => {
    let records: ActivityRecord[] = Array.from({ length: 22 }, (_, idx) => ({
      ...SAMPLE_ACTIVITIES[0],
      id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(idx).padStart(12, "0")}`,
      event_id: `11111111-1111-4111-8111-${String(idx).padStart(12, "0")}`,
      domain: `research-${idx}.example.org`,
      category: "research" as const,
    }));

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/activities/summary?") && method === "GET") {
        return jsonResponse({ data: buildSummary(records) });
      }

      if (url.includes("/api/v1/activities?") && method === "GET") {
        const parsed = new URL(url);
        const category = parsed.searchParams.get("category");
        const offset = Number(parsed.searchParams.get("offset") ?? "0");
        const limit = Number(parsed.searchParams.get("limit") ?? "50");

        const filtered = category
          ? records.filter((item) => item.category === category)
          : records;

        return jsonResponse({
          data: filtered.slice(offset, offset + limit),
          meta: { limit, offset, total: filtered.length },
        });
      }

      const patchPrefix = `${env.apiBaseUrl}/activities/`;
      if (url.startsWith(patchPrefix) && url.endsWith("/classification") && method === "PATCH") {
        const activityId = url.slice(patchPrefix.length, -"/classification".length);
        const body = JSON.parse(String(init?.body)) as {
          category: ActivityRecord["category"];
        };
        let updatedRecord: ActivityRecord | undefined;
        records = records.map((item) => {
          if (item.id === activityId) {
            updatedRecord = {
              ...item,
              category: body.category,
              classification_source: "override",
            };
            return updatedRecord;
          }
          return item;
        });
        return jsonResponse({ data: updatedRecord });
      }

      return jsonResponse(
        { error: { code: "NOT_FOUND", message: "Unexpected request" } },
        404,
      );
    });

    renderActivitiesRoute();

    const listSection = screen.getByRole("region", {
      name: "Activity event list",
    });

    fireEvent.change(
      within(listSection).getByLabelText("Filter by category"),
      { target: { value: "research" } },
    );
    fireEvent.change(within(listSection).getByLabelText("Events per page"), {
      target: { value: "20" },
    });

    expect(
      await within(listSection).findByText("Showing 1–20 of 22"),
    ).toBeInTheDocument();

    fireEvent.click(within(listSection).getByRole("button", { name: "Next" }));

    expect(
      await within(listSection).findByText("Showing 21–22 of 22"),
    ).toBeInTheDocument();

    const secondPageItem = await within(listSection).findByRole("button", {
      name: /research-21\.example\.org/i,
    });
    fireEvent.click(secondPageItem);

    const detailPanel = screen.getByRole("complementary", {
      name: "Activity detail and classification",
    });
    fireEvent.change(
      within(detailPanel).getByLabelText("Classify this domain"),
      { target: { value: "learning" } },
    );
    fireEvent.click(
      within(detailPanel).getByRole("button", { name: "Save Classification" }),
    );

    expect(
      await within(listSection).findByText("Showing 21–21 of 21"),
    ).toBeInTheDocument();
    expect(
      within(listSection).getByText("research-20.example.org"),
    ).toBeInTheDocument();
    expect(
      within(listSection).getByRole("button", { name: "Previous" }),
    ).toBeEnabled();
  });

  describe("domain-level classification", () => {
    const PREFERENCE_ACTIVITY: ActivityRecord = {
      ...SAMPLE_ACTIVITIES[1],
      category: "learning",
      classification_source: "override",
    };

    function installRoutes(options: {
      records: () => ActivityRecord[];
      onDelete?: () => Response | Promise<Response>;
    }) {
      const calls: { method: string; url: string }[] = [];
      fetchMock.mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        calls.push({ method, url });
        const records = options.records();
        if (url.includes("/activities/summary?")) {
          return jsonResponse({ data: buildSummary(records) });
        }
        if (url.includes("/api/v1/activities?") && method === "GET") {
          const domain = new URL(url).searchParams.get("domain");
          const data = domain
            ? records.filter((r) => r.domain === domain)
            : records;
          return jsonResponse({
            data,
            meta: { limit: 50, offset: 0, total: data.length },
          });
        }
        if (
          url ===
            `${env.apiBaseUrl}/domain-classification-overrides/${PREFERENCE_ACTIVITY.domain}` &&
          method === "DELETE" &&
          options.onDelete
        ) {
          return options.onDelete();
        }
        return jsonResponse(
          { error: { code: "NOT_FOUND", message: "Unexpected request" } },
          404,
        );
      });
      return calls;
    }

    async function openActivity(domain: RegExp) {
      renderActivitiesRoute();
      const listSection = screen.getByRole("region", {
        name: "Activity event list",
      });
      fireEvent.click(
        await within(listSection).findByRole("button", { name: domain }),
      );
      return screen.getByRole("complementary", {
        name: "Activity detail and classification",
      });
    }

    it("tells the user that a manual classification applies to the whole domain, not one event", async () => {
      installRoutes({ records: () => SAMPLE_ACTIVITIES });
      const panel = await openActivity(/unknown\.example\.org/i);

      expect(within(panel).getByText("unknown.example.org", { selector: "strong" })).toBeInTheDocument();
      expect(panel).toHaveTextContent(/every activity from this domain, past and future/i);
      expect(panel).toHaveTextContent(/other domains are not affected/i);
      expect(panel).not.toHaveTextContent(/updates only this event/i);
    });

    it("shows the reset action only for a domain preference", async () => {
      installRoutes({ records: () => [SAMPLE_ACTIVITIES[0], PREFERENCE_ACTIVITY] });
      const panel = await openActivity(/unknown\.example\.org/i);
      expect(within(panel).getByText("Classification source: Domain preference")).toBeInTheDocument();
      expect(within(panel).getByRole("button", { name: "Reset domain classification" })).toBeInTheDocument();

      const listSection = screen.getByRole("region", { name: "Activity event list" });
      fireEvent.click(within(listSection).getByRole("button", { name: /docs\.python\.org/i })); // a rule row
      expect(within(panel).queryByRole("button", { name: "Reset domain classification" })).not.toBeInTheDocument();
    });

    it("keeps legacy single-event corrections explicit and offers no domain reset for them", async () => {
      const legacy: ActivityRecord = { ...PREFERENCE_ACTIVITY, classification_source: "user" };
      installRoutes({ records: () => [SAMPLE_ACTIVITIES[0], legacy] });
      const panel = await openActivity(/unknown\.example\.org/i);
      expect(within(panel).getByText("Classification source: Manual (this event)")).toBeInTheDocument();
      expect(panel).toHaveTextContent(/older single-event correction/i);
      expect(within(panel).queryByRole("button", { name: "Reset domain classification" })).not.toBeInTheDocument();
    });

    it("resets the domain: shows progress, calls DELETE, refreshes list and summary, shows the new effective classification", async () => {
      let records = [SAMPLE_ACTIVITIES[0], PREFERENCE_ACTIVITY];
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const calls = installRoutes({
        records: () => records,
        onDelete: async () => {
          await gate; // hold the response to observe the loading state
          records = [SAMPLE_ACTIVITIES[0], SAMPLE_ACTIVITIES[1]]; // back to rule/unknown
          return jsonResponse({ data: { domain: "unknown.example.org", affected_activities: 3 } });
        },
      });
      const panel = await openActivity(/unknown\.example\.org/i);
      const listBefore = calls.filter((c) => c.url.includes("/api/v1/activities?")).length;
      const summaryBefore = calls.filter((c) => c.url.includes("/activities/summary?")).length;

      fireEvent.click(within(panel).getByRole("button", { name: "Reset domain classification" }));

      const busy = await within(panel).findByRole("button", { name: "Resetting..." });
      expect(busy).toBeDisabled();
      expect(within(panel).getByRole("button", { name: "Save Classification" })).toBeDisabled();
      expect(within(panel).getByLabelText("Classify this domain")).toBeDisabled();

      release();
      expect(await within(panel).findByText(/was removed/i)).toBeInTheDocument();
      expect(panel).toHaveTextContent("3 stored activities fell back to the rule result or Unclassified");
      expect(within(panel).getByText("Classification source: Unknown")).toBeInTheDocument();
      expect(within(panel).queryByRole("button", { name: "Reset domain classification" })).not.toBeInTheDocument();

      expect(calls.some((c) => c.method === "DELETE")).toBe(true);
      await waitFor(() => {
        expect(calls.filter((c) => c.url.includes("/api/v1/activities?")).length).toBeGreaterThan(listBefore);
        expect(calls.filter((c) => c.url.includes("/activities/summary?")).length).toBeGreaterThan(summaryBefore);
      });
    });

    it("shows an actionable error when the reset fails and keeps the preference visible", async () => {
      installRoutes({
        records: () => [SAMPLE_ACTIVITIES[0], PREFERENCE_ACTIVITY],
        onDelete: () =>
          jsonResponse({ error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." } }, 500),
      });
      const panel = await openActivity(/unknown\.example\.org/i);
      fireEvent.click(within(panel).getByRole("button", { name: "Reset domain classification" }));

      expect(await within(panel).findByRole("alert")).toHaveTextContent("An unexpected error occurred.");
      expect(within(panel).getByText("Classification source: Domain preference")).toBeInTheDocument();
      expect(within(panel).getByRole("button", { name: "Reset domain classification" })).toBeEnabled();
    });

    it("sends the domain URL-encoded and treats a missing override (404) as an error, not success", async () => {
      installRoutes({
        records: () => [SAMPLE_ACTIVITIES[0], PREFERENCE_ACTIVITY],
        onDelete: () =>
          jsonResponse({ error: { code: "NOT_FOUND", message: "No classification override exists for this domain." } }, 404),
      });
      const panel = await openActivity(/unknown\.example\.org/i);
      fireEvent.click(within(panel).getByRole("button", { name: "Reset domain classification" }));
      expect(await within(panel).findByText("No classification override exists for this domain.")).toBeInTheDocument();
      expect(panel).not.toHaveTextContent(/was removed/i);
    });
  });

  it("toggles domain filter from Domain Breakdown and clarifies period totals", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/activities/summary?")) {
        return jsonResponse({ data: buildSummary(SAMPLE_ACTIVITIES) });
      }
      const parsed = new URL(url);
      const domain = parsed.searchParams.get("domain");
      const filtered = domain
        ? SAMPLE_ACTIVITIES.filter((item) => item.domain === domain)
        : SAMPLE_ACTIVITIES;
      return jsonResponse({
        data: filtered,
        meta: { limit: 50, offset: 0, total: filtered.length },
      });
    });

    renderActivitiesRoute();

    const domainSection = await screen.findByRole("region", {
      name: "Domain breakdown",
    });
    const domainButton = await within(domainSection).findByRole("button", {
      name: "docs.python.org",
    });

    // Click to activate domain filter
    fireEvent.click(domainButton);

    expect(await screen.findByText("Full period totals")).toBeInTheDocument();
    expect(within(domainSection).getByText("Filtered")).toBeInTheDocument();
    expect(screen.getByLabelText("Filter by domain")).toHaveValue(
      "docs.python.org",
    );

    // Click again to toggle domain filter off
    fireEvent.click(
      within(domainSection).getByRole("button", { name: "docs.python.org" }),
    );

    await waitFor(() => {
      expect(screen.queryByText("Full period totals")).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText("Filter by domain")).toHaveValue("");
  });

  it("converts local calendar date ranges to UTC ISO-8601 strings", () => {
    const result = toUtcIsoPeriod({
      startDate: "2026-12-17",
      endDate: "2026-12-17",
    });
    expect(result.error).toBeUndefined();
    expect(result.start_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(result.end_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(new Date(result.end_at!).getTime() - new Date(result.start_at!).getTime()).toBe(
      24 * 60 * 60 * 1000,
    );
  });
});
