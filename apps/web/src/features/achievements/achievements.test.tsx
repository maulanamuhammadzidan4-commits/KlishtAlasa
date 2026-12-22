import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appRoutes } from "@/app/router";
import { ThemeProvider } from "@/app/theme-provider";
import { toLocalDateTimeInputValue } from "@/features/achievements/labels";
import {
  isSummaryPeriodTooLong,
  validateAchievementForm,
} from "@/features/achievements/validation";
import type { Achievement, AchievementSummary } from "@/types/achievements";
import type { Goal } from "@/types/goals";

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderProgressRoute() {
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter(appRoutes, {
    initialEntries: ["/progress"],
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

const ACTIVE_GOAL: Goal = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Master MEXT algebra",
  description: "Quadratics and polynomials",
  category: "mathematics",
  parent_goal_id: null,
  priority: 1,
  status: "active",
  target_date: "2027-06-30",
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};

const COMPLETED_GOAL: Goal = {
  id: "22222222-2222-4222-8222-222222222222",
  title: "Finish kanji deck 1",
  description: null,
  category: "japanese",
  parent_goal_id: null,
  priority: 2,
  status: "completed",
  target_date: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-10T10:00:00Z",
};

const ARCHIVED_GOAL: Goal = {
  id: "33333333-3333-4333-8333-333333333333",
  title: "Old grammar goal",
  description: null,
  category: "english",
  parent_goal_id: null,
  priority: 3,
  status: "archived",
  target_date: null,
  created_at: "2026-11-01T10:00:00Z",
  updated_at: "2026-11-15T10:00:00Z",
};

const SAMPLE_ACHIEVEMENT: Achievement = {
  id: "aaaa1111-1111-4111-8111-111111111111",
  goal_id: ACTIVE_GOAL.id,
  category: "mathematics",
  title: "Completed quadratic equations practice",
  description: "Solved a timed practice set.",
  quantity: 20,
  unit: "questions",
  score: 16,
  score_max: 20,
  achieved_at: "2026-12-15T10:00:00Z",
  created_at: "2026-12-22T09:00:00Z",
  updated_at: "2026-12-22T09:00:00Z",
};

const SAMPLE_SUMMARY: AchievementSummary = {
  basis: "manual_achievements",
  note: "Counts and totals come only from manually recorded achievements. They are not derived from activity time and are not proof of mastery.",
  period: {
    start_at: "2026-11-23T00:00:00Z",
    end_at: "2026-12-23T00:00:00Z",
  },
  filters: { category: null, goal_id: null },
  timezone: "UTC",
  bucket: "week",
  total_achievements: 3,
  by_category: [
    {
      category: "mathematics",
      achievements: 2,
      quantities: [
        { unit: "pages", total: 12, entries: 1 },
        { unit: "questions", total: 20, entries: 1 },
      ],
      scores: {
        entries: 1,
        total_score: 16,
        total_score_max: 20,
        score_ratio: 0.8,
      },
    },
    { category: "english", achievements: 0, quantities: [], scores: null },
    { category: "japanese", achievements: 1, quantities: [], scores: null },
    { category: "academic", achievements: 0, quantities: [], scores: null },
    { category: "discipline", achievements: 0, quantities: [], scores: null },
  ],
  buckets: [
    { start_date: "2026-12-07", achievements: 1 },
    { start_date: "2026-12-14", achievements: 2 },
  ],
};

function makeEmptySummary(): AchievementSummary {
  return {
    ...SAMPLE_SUMMARY,
    total_achievements: 0,
    by_category: SAMPLE_SUMMARY.by_category.map((row) => ({
      ...row,
      achievements: 0,
      quantities: [],
      scores: null,
    })),
    buckets: [],
  };
}

describe("M4 Progress Tracker", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("renders loading states and then empty state when no achievements exist", async () => {
    let resolveList!: (response: Response) => void;
    let resolveSummary!: (response: Response) => void;

    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/goals?")) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { limit: 100, offset: 0, total: 0 } }),
        );
      }
      if (url.includes("/achievements/summary?")) {
        return new Promise<Response>((resolve) => {
          resolveSummary = resolve;
        });
      }
      if (url.includes("/achievements?")) {
        return new Promise<Response>((resolve) => {
          resolveList = resolve;
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderProgressRoute();

    expect(screen.getByText("Loading progress summary...")).toBeInTheDocument();
    expect(screen.getByText("Loading achievements...")).toBeInTheDocument();

    resolveSummary(jsonResponse({ data: makeEmptySummary() }));
    resolveList(
      jsonResponse({
        data: [],
        meta: { limit: 50, offset: 0, total: 0 },
      }),
    );

    expect(
      await screen.findByText("No achievements recorded in this period"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/not derived from activity time and are not proof of mastery/i),
    ).toBeInTheDocument();
  });

  it("renders error states with retry for summary and list", async () => {
    let fail = true;

    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/goals?")) {
        return jsonResponse({
          data: [ACTIVE_GOAL],
          meta: { limit: 100, offset: 0, total: 1 },
        });
      }
      if (url.includes("/achievements/summary?")) {
        if (fail) {
          return jsonResponse(
            { error: { code: "VALIDATION_ERROR", message: "Bad period." } },
            422,
          );
        }
        return jsonResponse({ data: SAMPLE_SUMMARY });
      }
      if (url.includes("/achievements?")) {
        if (fail) {
          return jsonResponse(
            { error: { code: "INTERNAL_ERROR", message: "Storage failure." } },
            500,
          );
        }
        return jsonResponse({
          data: [SAMPLE_ACHIEVEMENT],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderProgressRoute();

    expect(
      await screen.findByText("Unable to load progress summary"),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Unable to load achievements"),
    ).toBeInTheDocument();

    fail = false;
    const retryButtons = screen.getAllByRole("button", { name: "Retry" });
    fireEvent.click(retryButtons[0]);
    fireEvent.click(retryButtons[1]);

    expect(
      await screen.findByText(SAMPLE_ACHIEVEMENT.title),
    ).toBeInTheDocument();
    const categoryTotals = screen.getByLabelText("Category totals");
    expect(within(categoryTotals).getByText("20 questions")).toBeInTheDocument();
    expect(within(categoryTotals).getByText("12 pages")).toBeInTheDocument();
    expect(within(categoryTotals).getByText("80%")).toBeInTheDocument();
  });

  it("renders summary breakdowns by unit, score ratio disclaimer, and switches trend buckets", async () => {
    const summaryUrls: string[] = [];

    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/goals?")) {
        return jsonResponse({
          data: [ACTIVE_GOAL],
          meta: { limit: 100, offset: 0, total: 1 },
        });
      }
      if (url.includes("/achievements/summary?")) {
        summaryUrls.push(url);
        const parsed = new URL(url);
        const bucket = parsed.searchParams.get("bucket") ?? "none";
        return jsonResponse({
          data: {
            ...SAMPLE_SUMMARY,
            bucket,
            buckets:
              bucket === "none"
                ? null
                : [
                    { start_date: "2026-12-01", achievements: 1 },
                    { start_date: "2026-12-15", achievements: 2 },
                  ],
          },
        });
      }
      if (url.includes("/achievements?")) {
        return jsonResponse({
          data: [SAMPLE_ACHIEVEMENT],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderProgressRoute();

    const categoryTotals = await screen.findByLabelText("Category totals");
    expect(within(categoryTotals).getByText("12 pages")).toBeInTheDocument();
    expect(within(categoryTotals).getByText("20 questions")).toBeInTheDocument();
    expect(
      screen.getAllByText(/Recorded score ratio \(not mastery\)/i).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText(/Weekly \(Mon\) Trend/i)).toBeInTheDocument();
    expect(summaryUrls[0]).toContain("bucket=week");
    expect(summaryUrls[0]).toContain("timezone=");

    fireEvent.change(screen.getByLabelText("Trend bucket"), {
      target: { value: "month" },
    });
    expect(await screen.findByText(/Monthly Trend/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Trend bucket"), {
      target: { value: "none" },
    });
    await waitFor(() => {
      expect(screen.queryByLabelText("Achievement trend")).not.toBeInTheDocument();
    });
  });

  it("applies category and goal filters to both list and summary requests and supports pagination", async () => {
    const requestedUrls: string[] = [];

    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes("/goals?")) {
        return jsonResponse({
          data: [ACTIVE_GOAL, ARCHIVED_GOAL],
          meta: { limit: 100, offset: 0, total: 2 },
        });
      }
      if (url.includes("/achievements/summary?")) {
        return jsonResponse({ data: SAMPLE_SUMMARY });
      }
      if (url.includes("/achievements?")) {
        const parsed = new URL(url);
        const offset = Number(parsed.searchParams.get("offset") ?? 0);
        return jsonResponse({
          data: [
            {
              ...SAMPLE_ACHIEVEMENT,
              id: `ach-${offset}`,
              title: `Achievement page offset ${offset}`,
            },
          ],
          meta: {
            limit: Number(parsed.searchParams.get("limit") ?? 50),
            offset,
            total: 25,
          },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderProgressRoute();
    await screen.findByText("Achievement page offset 0");

    fireEvent.change(screen.getByLabelText("Filter by category"), {
      target: { value: "mathematics" },
    });
    fireEvent.change(screen.getByLabelText("Filter by goal"), {
      target: { value: ACTIVE_GOAL.id },
    });

    await waitFor(() => {
      const listMatch = requestedUrls.some(
        (url) =>
          url.includes("/achievements?") &&
          url.includes("category=mathematics") &&
          url.includes(`goal_id=${ACTIVE_GOAL.id}`),
      );
      const summaryMatch = requestedUrls.some(
        (url) =>
          url.includes("/achievements/summary?") &&
          url.includes("category=mathematics") &&
          url.includes(`goal_id=${ACTIVE_GOAL.id}`),
      );
      expect(listMatch).toBe(true);
      expect(summaryMatch).toBe(true);
    });

    fireEvent.change(screen.getByLabelText("Items per page"), {
      target: { value: "20" },
    });
    await waitFor(() => {
      expect(
        requestedUrls.some(
          (url) => url.includes("/achievements?") && url.includes("limit=20"),
        ),
      ).toBe(true);
    });

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => {
      expect(
        requestedUrls.some(
          (url) => url.includes("/achievements?") && url.includes("offset=20"),
        ),
      ).toBe(true);
    });
  });

  it("creates an achievement without task_id and validates paired fields client-side", async () => {
    let createdPayload: Record<string, unknown> | null = null;
    let items: Achievement[] = [];

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/goals?") && method === "GET") {
        return jsonResponse({
          data: [ACTIVE_GOAL, COMPLETED_GOAL, ARCHIVED_GOAL],
          meta: { limit: 100, offset: 0, total: 3 },
        });
      }
      if (url.includes("/achievements/summary?") && method === "GET") {
        return jsonResponse({ data: SAMPLE_SUMMARY });
      }
      if (url.includes("/achievements?") && method === "GET") {
        return jsonResponse({
          data: items,
          meta: { limit: 50, offset: 0, total: items.length },
        });
      }
      if (url.endsWith("/achievements") && method === "POST") {
        createdPayload = JSON.parse(String(init?.body)) as Record<
          string,
          unknown
        >;
        const created: Achievement = {
          ...SAMPLE_ACHIEVEMENT,
          title: String(createdPayload.title),
          description: (createdPayload.description as string | null) ?? null,
          goal_id: (createdPayload.goal_id as string | null) ?? null,
          quantity: (createdPayload.quantity as number | null) ?? null,
          unit: (createdPayload.unit as string | null) ?? null,
          score: (createdPayload.score as number | null) ?? null,
          score_max: (createdPayload.score_max as number | null) ?? null,
        };
        items = [created];
        return jsonResponse({ data: created }, 201);
      }
      if (
        url.endsWith(`/achievements/${SAMPLE_ACHIEVEMENT.id}`) &&
        method === "GET"
      ) {
        return jsonResponse({ data: items[0] ?? SAMPLE_ACHIEVEMENT });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderProgressRoute();
    await screen.findByText("No achievements recorded in this period");

    // Open create form from header button.
    fireEvent.click(
      screen.getAllByRole("button", { name: "Record Achievement" })[0],
    );

    const goalSelect = screen.getByLabelText("Linked Goal (Optional)");
    // Archived goal must not be offered when creating.
    expect(
      within(goalSelect).queryByRole("option", { name: /Old grammar goal/ }),
    ).not.toBeInTheDocument();
    // Completed goal IS allowed.
    expect(
      within(goalSelect).getByRole("option", { name: /Finish kanji deck 1/ }),
    ).toBeInTheDocument();

    // Missing unit while quantity is filled triggers client validation.
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Solved algebra drill" },
    });
    fireEvent.change(screen.getByLabelText("Quantity"), {
      target: { value: "15" },
    });
    fireEvent.click(
      within(screen.getByLabelText("Achievement inspector")).getByRole(
        "button",
        { name: "Record Achievement" },
      ),
    );
    expect(
      await screen.findByText("Unit is required when a quantity is set."),
    ).toBeInTheDocument();
    expect(createdPayload).toBeNull();

    // Complete valid form.
    fireEvent.change(screen.getByLabelText("Unit"), {
      target: { value: "questions" },
    });
    fireEvent.change(screen.getByLabelText("Score"), {
      target: { value: "13" },
    });
    fireEvent.change(screen.getByLabelText("Max Score"), {
      target: { value: "15" },
    });
    fireEvent.change(goalSelect, { target: { value: COMPLETED_GOAL.id } });
    fireEvent.change(screen.getByLabelText("Achieved At"), {
      target: { value: toLocalDateTimeInputValue(new Date("2026-12-15T10:00:00Z")) },
    });

    fireEvent.click(
      within(screen.getByLabelText("Achievement inspector")).getByRole(
        "button",
        { name: "Record Achievement" },
      ),
    );

    expect(await screen.findByText("Achievement recorded.")).toBeInTheDocument();
    expect(createdPayload).not.toBeNull();
    expect(createdPayload).not.toHaveProperty("task_id");
    expect(createdPayload).toMatchObject({
      category: "mathematics",
      title: "Solved algebra drill",
      goal_id: COMPLETED_GOAL.id,
      quantity: 15,
      unit: "questions",
      score: 13,
      score_max: 15,
    });
  });

  it("edits an achievement with minimal PATCH (preserving archived goal) and clears paired fields with null", async () => {
    const patchBodies: Array<Record<string, unknown>> = [];
    const archivedLinkedAchievement: Achievement = {
      ...SAMPLE_ACHIEVEMENT,
      goal_id: ARCHIVED_GOAL.id,
    };
    let current = archivedLinkedAchievement;

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/goals?") && method === "GET") {
        return jsonResponse({
          data: [ACTIVE_GOAL, ARCHIVED_GOAL],
          meta: { limit: 100, offset: 0, total: 2 },
        });
      }
      if (url.includes("/achievements/summary?") && method === "GET") {
        return jsonResponse({ data: SAMPLE_SUMMARY });
      }
      if (url.includes("/achievements?") && method === "GET") {
        return jsonResponse({
          data: [current],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      if (url.endsWith(`/achievements/${current.id}`) && method === "GET") {
        return jsonResponse({ data: current });
      }
      if (url.endsWith(`/achievements/${current.id}`) && method === "PATCH") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        patchBodies.push(body);
        current = {
          ...current,
          ...body,
          updated_at: "2026-12-22T10:00:00Z",
        } as Achievement;
        return jsonResponse({ data: current });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderProgressRoute();
    fireEvent.click(await screen.findByText(current.title));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));

    // Existing archived goal link is preserved in the select.
    expect(screen.getByLabelText("Linked Goal (Optional)")).toHaveValue(
      ARCHIVED_GOAL.id,
    );

    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Updated quadratic practice" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Clear quantity" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    expect(await screen.findByText("Achievement updated.")).toBeInTheDocument();
    expect(patchBodies).toEqual([
      {
        title: "Updated quadratic practice",
        quantity: null,
        unit: null,
      },
    ]);
  });

  it("requires confirmation for permanent hard delete and handles 404 errors", async () => {
    let deleteAttempt = 0;
    let detailGetAttempt = 0;

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/goals?") && method === "GET") {
        return jsonResponse({
          data: [ACTIVE_GOAL],
          meta: { limit: 100, offset: 0, total: 1 },
        });
      }
      if (url.includes("/achievements/summary?") && method === "GET") {
        return jsonResponse({ data: SAMPLE_SUMMARY });
      }
      if (url.includes("/achievements?") && method === "GET") {
        return jsonResponse({
          data: deleteAttempt >= 2 ? [] : [SAMPLE_ACHIEVEMENT],
          meta: { limit: 50, offset: 0, total: deleteAttempt >= 2 ? 0 : 1 },
        });
      }
      if (
        url.endsWith(`/achievements/${SAMPLE_ACHIEVEMENT.id}`) &&
        method === "GET"
      ) {
        detailGetAttempt += 1;
        return jsonResponse({ data: SAMPLE_ACHIEVEMENT });
      }
      if (
        url.endsWith(`/achievements/${SAMPLE_ACHIEVEMENT.id}`) &&
        method === "DELETE"
      ) {
        deleteAttempt += 1;
        if (deleteAttempt === 1) {
          return jsonResponse(
            {
              error: {
                code: "NOT_FOUND",
                message: "Achievement not found.",
              },
            },
            404,
          );
        }
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderProgressRoute();
    fireEvent.click(await screen.findByText(SAMPLE_ACHIEVEMENT.title));
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));

    expect(
      screen.getByText("Permanently delete this achievement?"),
    ).toBeInTheDocument();
    expect(screen.getByText(/no archive state/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Confirm Delete" }));
    expect(
      await screen.findByText("Achievement not found."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Confirm Delete" }));
    expect(
      await screen.findByText("Select an achievement to inspect"),
    ).toBeInTheDocument();
    expect(detailGetAttempt).toBe(1);
  });

  it("blocks summary request when custom range exceeds 366 days", async () => {
    const summaryUrls: string[] = [];

    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/goals?")) {
        return jsonResponse({
          data: [],
          meta: { limit: 100, offset: 0, total: 0 },
        });
      }
      if (url.includes("/achievements/summary?")) {
        summaryUrls.push(url);
        return jsonResponse({ data: makeEmptySummary() });
      }
      if (url.includes("/achievements?")) {
        return jsonResponse({
          data: [],
          meta: { limit: 50, offset: 0, total: 0 },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderProgressRoute();
    await screen.findByText("No achievements recorded in this period");
    const initialCount = summaryUrls.length;

    fireEvent.change(screen.getByLabelText("Start Date"), {
      target: { value: "2024-01-01" },
    });
    fireEvent.change(screen.getByLabelText("End Date"), {
      target: { value: "2026-12-22" },
    });

    expect(
      await screen.findByText(/Summary period cannot exceed 366 days/i),
    ).toBeInTheDocument();
    expect(summaryUrls).toHaveLength(initialCount);
  });

  it("validates contract rules for scores, quantities, dates, and empty PATCH", () => {
    const goalsById = new Map<string, Goal>([
      [ACTIVE_GOAL.id, ACTIVE_GOAL],
      [ARCHIVED_GOAL.id, ARCHIVED_GOAL],
    ]);
    const nowMs = Date.parse("2026-12-22T10:00:00Z");

    // Score > score_max
    const overScore = validateAchievementForm(
      {
        category: "mathematics",
        title: "Test",
        description: "",
        goal_id: "",
        quantity: "",
        unit: "",
        score: "25",
        score_max: "20",
        achieved_at: toLocalDateTimeInputValue(new Date("2026-12-22T09:00:00Z")),
      },
      { mode: "create", goalsById, nowMs },
    );
    expect(overScore.errors.score).toBe("Score cannot exceed max score.");

    // Date before 2000-01-01 UTC
    const tooOld = validateAchievementForm(
      {
        category: "mathematics",
        title: "Test",
        description: "",
        goal_id: "",
        quantity: "",
        unit: "",
        score: "",
        score_max: "",
        achieved_at: toLocalDateTimeInputValue(new Date("1999-12-31T23:00:00Z")),
      },
      { mode: "create", goalsById, nowMs },
    );
    expect(tooOld.errors.achieved_at).toMatch(/January 1, 2000/);

    // Date > now + 5 minutes
    const future = validateAchievementForm(
      {
        category: "mathematics",
        title: "Test",
        description: "",
        goal_id: "",
        quantity: "",
        unit: "",
        score: "",
        score_max: "",
        achieved_at: toLocalDateTimeInputValue(new Date(nowMs + 10 * 60 * 1000)),
      },
      { mode: "create", goalsById, nowMs },
    );
    expect(future.errors.achieved_at).toMatch(/5 minutes in the future/);

    // Empty PATCH rejected client-side
    const unchanged = validateAchievementForm(
      {
        category: SAMPLE_ACHIEVEMENT.category,
        title: SAMPLE_ACHIEVEMENT.title,
        description: SAMPLE_ACHIEVEMENT.description ?? "",
        goal_id: SAMPLE_ACHIEVEMENT.goal_id ?? "",
        quantity: String(SAMPLE_ACHIEVEMENT.quantity),
        unit: SAMPLE_ACHIEVEMENT.unit ?? "",
        score: String(SAMPLE_ACHIEVEMENT.score),
        score_max: String(SAMPLE_ACHIEVEMENT.score_max),
        achieved_at: toLocalDateTimeInputValue(
          new Date(SAMPLE_ACHIEVEMENT.achieved_at),
        ),
      },
      {
        mode: "edit",
        initialAchievement: SAMPLE_ACHIEVEMENT,
        goalsById,
        nowMs,
      },
    );
    expect(unchanged.errors.form).toBe("Make at least one change before saving.");

    // Newly selecting an archived goal rejected
    const archivedNew = validateAchievementForm(
      {
        category: "english",
        title: "Reading",
        description: "",
        goal_id: ARCHIVED_GOAL.id,
        quantity: "",
        unit: "",
        score: "",
        score_max: "",
        achieved_at: toLocalDateTimeInputValue(new Date("2026-12-22T09:00:00Z")),
      },
      { mode: "create", goalsById, nowMs },
    );
    expect(archivedNew.errors.goal_id).toMatch(/Archived goals/);

    // 366-day summary limit
    expect(
      isSummaryPeriodTooLong("2025-01-01T00:00:00Z", "2026-01-02T00:00:00Z"),
    ).toBe(false);
    expect(
      isSummaryPeriodTooLong("2025-01-01T00:00:00Z", "2026-01-03T00:00:00Z"),
    ).toBe(true);
  });
});
