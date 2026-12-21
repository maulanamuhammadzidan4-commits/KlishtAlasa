import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appRoutes } from "@/app/router";
import { ThemeProvider } from "@/app/theme-provider";
import {
  validateGoalForm,
  wouldCreateParentCycle,
} from "@/features/goals/validation";
import type { Goal } from "@/types/goals";

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderGoalsRoute() {
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter(appRoutes, {
    initialEntries: ["/goals"],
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

const SAMPLE_GOAL: Goal = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Master MEXT calculus",
  description: "Complete past exam differentiation and integration sets.",
  category: "mathematics",
  parent_goal_id: null,
  priority: 1,
  status: "active",
  target_date: "2027-06-30",
  created_at: "2026-12-15T10:00:00Z",
  updated_at: "2026-12-15T10:00:00Z",
};

describe("Goal Management", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("renders empty state when backend returns no goals", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: [],
        meta: { limit: 50, offset: 0, total: 0 },
      }),
    );

    renderGoalsRoute();

    expect(
      await screen.findByText("No goals yet"),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/api/v1/goals?limit=50&offset=0",
      expect.any(Object),
    );
  });

  it("renders error state with retry when goal fetch fails", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          error: {
            code: "INTERNAL_ERROR",
            message: "Database unavailable.",
          },
        },
        500,
      ),
    );

    renderGoalsRoute();

    expect(
      await screen.findByText("Unable to load goals"),
    ).toBeInTheDocument();
    expect(screen.getByText("Database unavailable.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("validates create form client-side before sending POST request", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: [],
        meta: { limit: 50, offset: 0, total: 0 },
      }),
    );

    renderGoalsRoute();

    await screen.findByText("No goals yet");
    fireEvent.click(screen.getByRole("button", { name: "New Goal" }));
    fireEvent.click(screen.getByRole("button", { name: "Create Goal" }));

    expect(await screen.findByText("Title is required.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("creates, inspects detail, updates, and archives a goal via documented API endpoints", async () => {
    const createdGoal: Goal = { ...SAMPLE_GOAL };
    const updatedGoal: Goal = {
      ...SAMPLE_GOAL,
      title: "Master MEXT calculus & vectors",
      status: "completed",
      updated_at: "2026-12-15T11:00:00Z",
    };
    const archivedGoal: Goal = {
      ...updatedGoal,
      status: "archived",
      updated_at: "2026-12-15T12:00:00Z",
    };

    let currentList: Goal[] = [];

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.startsWith("http://127.0.0.1:8000/api/v1/goals?") && method === "GET") {
        return jsonResponse({
          data: currentList,
          meta: { limit: 50, offset: 0, total: currentList.length },
        });
      }

      if (url === "http://127.0.0.1:8000/api/v1/goals" && method === "POST") {
        currentList = [createdGoal];
        return jsonResponse({ data: createdGoal }, 201);
      }

      if (url === `http://127.0.0.1:8000/api/v1/goals/${createdGoal.id}` && method === "GET") {
        return jsonResponse({ data: currentList[0] ?? createdGoal });
      }

      if (url === `http://127.0.0.1:8000/api/v1/goals/${createdGoal.id}` && method === "PATCH") {
        currentList = [updatedGoal];
        return jsonResponse({ data: updatedGoal });
      }

      if (
        url === `http://127.0.0.1:8000/api/v1/goals/${createdGoal.id}/archive` &&
        method === "POST"
      ) {
        currentList = [archivedGoal];
        return jsonResponse({ data: archivedGoal });
      }

      return jsonResponse(
        { error: { code: "NOT_FOUND", message: "Unexpected request" } },
        404,
      );
    });

    renderGoalsRoute();

    await screen.findByText("No goals yet");

    // Create goal
    fireEvent.click(screen.getByRole("button", { name: "New Goal" }));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Master MEXT calculus" },
    });
    fireEvent.change(screen.getByLabelText("Priority"), {
      target: { value: "1" },
    });
    fireEvent.change(screen.getByLabelText("Target Date"), {
      target: { value: "2027-06-30" },
    });
    fireEvent.change(screen.getByLabelText("Description"), {
      target: {
        value: "Complete past exam differentiation and integration sets.",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Goal" }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 2, name: "Master MEXT calculus" }),
      ).toBeInTheDocument();
    });
    expect(screen.getByText("Goal created.")).toBeInTheDocument();

    // Edit goal
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Master MEXT calculus & vectors" },
    });
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "completed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          level: 2,
          name: "Master MEXT calculus & vectors",
        }),
      ).toBeInTheDocument();
    });
    expect(screen.getByText("Goal updated.")).toBeInTheDocument();

    // Archive goal with confirmation
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Archive" }));

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Archive" }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByText("Goal archived.")).toBeInTheDocument();
  });

  it("handles mutation errors gracefully without unhandled rejections and keeps archive confirmation open", async () => {
    const goal: Goal = { ...SAMPLE_GOAL };

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.startsWith("http://127.0.0.1:8000/api/v1/goals?") && method === "GET") {
        return jsonResponse({
          data: [goal],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }

      if (url === `http://127.0.0.1:8000/api/v1/goals/${goal.id}` && method === "GET") {
        return jsonResponse({ data: goal });
      }

      if (
        url === `http://127.0.0.1:8000/api/v1/goals/${goal.id}/archive` &&
        method === "POST"
      ) {
        return jsonResponse(
          { error: { code: "CONFLICT", message: "Goal is already archived." } },
          409,
        );
      }

      return jsonResponse(
        { error: { code: "NOT_FOUND", message: "Unexpected request" } },
        404,
      );
    });

    renderGoalsRoute();

    const listSection = screen.getByRole("region", { name: "Goals list" });
    const goalButton = await within(listSection).findByRole("button", {
      name: /^Master MEXT calculus/i,
    });
    fireEvent.click(goalButton);

    const detailSection = screen.getByRole("complementary", {
      name: "Goal inspector",
    });
    fireEvent.click(
      await within(detailSection).findByRole("button", { name: "Archive" }),
    );
    fireEvent.click(
      within(detailSection).getByRole("button", { name: "Confirm Archive" }),
    );

    expect(
      await within(detailSection).findByText("Goal is already archived."),
    ).toBeInTheDocument();
    expect(
      within(detailSection).getByRole("button", { name: "Confirm Archive" }),
    ).toBeInTheDocument();
  });

  it("preserves parent_goal_id on edit when the parent goal is not in the current list", async () => {
    const missingParentId = "99999999-9999-4999-8999-999999999999";
    const childGoal: Goal = {
      ...SAMPLE_GOAL,
      parent_goal_id: missingParentId,
    };
    let patchBody: Record<string, unknown> | undefined;

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.startsWith("http://127.0.0.1:8000/api/v1/goals?") && method === "GET") {
        return jsonResponse({
          data: [childGoal],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }

      if (url === `http://127.0.0.1:8000/api/v1/goals/${childGoal.id}` && method === "GET") {
        return jsonResponse({ data: childGoal });
      }

      if (url === `http://127.0.0.1:8000/api/v1/goals/${childGoal.id}` && method === "PATCH") {
        patchBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return jsonResponse({ data: childGoal });
      }

      return jsonResponse(
        { error: { code: "NOT_FOUND", message: "Unexpected request" } },
        404,
      );
    });

    renderGoalsRoute();

    const editBtn = await screen.findByRole("button", {
      name: `Edit ${childGoal.title}`,
    });
    fireEvent.click(editBtn);

    expect(screen.getByLabelText("Parent Goal (Optional)")).toHaveValue(
      missingParentId,
    );

    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(patchBody).toBeDefined();
    });
    expect(patchBody?.parent_goal_id).toBe(missingParentId);
  });

  it("clamps pagination offset when archiving removes the last active goal on page two", async () => {
    let goalsList: Goal[] = Array.from({ length: 21 }, (_, idx) => ({
      ...SAMPLE_GOAL,
      id: `11111111-1111-4111-8111-${String(idx).padStart(12, "0")}`,
      title: `Goal ${idx}`,
      status: "active" as const,
    }));

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.startsWith("http://127.0.0.1:8000/api/v1/goals?") && method === "GET") {
        const parsed = new URL(url);
        const status = parsed.searchParams.get("status");
        const offset = Number(parsed.searchParams.get("offset") ?? "0");
        const limit = Number(parsed.searchParams.get("limit") ?? "50");

        const filtered = status
          ? goalsList.filter((item) => item.status === status)
          : goalsList;

        return jsonResponse({
          data: filtered.slice(offset, offset + limit),
          meta: { limit, offset, total: filtered.length },
        });
      }

      const prefix = "http://127.0.0.1:8000/api/v1/goals/";
      if (url.startsWith(prefix) && url.endsWith("/archive") && method === "POST") {
        const id = url.slice(prefix.length, -"/archive".length);
        let archived: Goal | undefined;
        goalsList = goalsList.map((item) => {
          if (item.id === id) {
            archived = { ...item, status: "archived" };
            return archived;
          }
          return item;
        });
        return jsonResponse({ data: archived });
      }

      if (url.startsWith(prefix) && method === "GET") {
        const id = url.slice(prefix.length);
        return jsonResponse({
          data: goalsList.find((item) => item.id === id) ?? goalsList[0],
        });
      }

      return jsonResponse(
        { error: { code: "NOT_FOUND", message: "Unexpected request" } },
        404,
      );
    });

    renderGoalsRoute();

    const listSection = screen.getByRole("region", { name: "Goals list" });
    fireEvent.change(within(listSection).getByLabelText("Filter by status"), {
      target: { value: "active" },
    });
    fireEvent.change(within(listSection).getByLabelText("Goals per page"), {
      target: { value: "20" },
    });

    expect(
      await within(listSection).findByText("Showing 1–20 of 21"),
    ).toBeInTheDocument();

    fireEvent.click(within(listSection).getByRole("button", { name: "Next" }));

    expect(
      await within(listSection).findByText("Showing 21–21 of 21"),
    ).toBeInTheDocument();

    const lastGoalBtn = await within(listSection).findByRole("button", {
      name: /^Goal 20/i,
    });
    fireEvent.click(lastGoalBtn);

    const detailSection = screen.getByRole("complementary", {
      name: "Goal inspector",
    });
    fireEvent.click(
      await within(detailSection).findByRole("button", { name: "Archive" }),
    );
    fireEvent.click(
      within(detailSection).getByRole("button", { name: "Confirm Archive" }),
    );

    expect(
      await within(listSection).findByText("Showing 1–20 of 20"),
    ).toBeInTheDocument();
    expect(within(listSection).getByText("Goal 0")).toBeInTheDocument();
    expect(within(listSection).queryByText("No matching goals found")).not.toBeInTheDocument();
  });

  it("prevents parent goal cycles and invalid dates in validation", () => {
    const goalA: Goal = {
      ...SAMPLE_GOAL,
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      parent_goal_id: null,
    };
    const goalB: Goal = {
      ...SAMPLE_GOAL,
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      parent_goal_id: goalA.id,
    };

    expect(wouldCreateParentCycle(goalA.id, goalB.id, [goalA, goalB])).toBe(true);

    const invalidDateResult = validateGoalForm(
      {
        title: "Valid title",
        description: "",
        category: "japanese",
        parent_goal_id: "",
        priority: "2",
        status: "active",
        target_date: "2026-02-30",
      },
      { mode: "create" },
    );

    expect(invalidDateResult.errors.target_date).toBe(
      "Target date must be a valid YYYY-MM-DD date.",
    );
  });

  it("accepts a 120-character title and rejects a 121-character title", async () => {
    const title120 = "a".repeat(120);
    const title121 = "a".repeat(121);

    const validResult = validateGoalForm(
      {
        title: title120,
        description: "",
        category: "mathematics",
        parent_goal_id: "",
        priority: "2",
        status: "active",
        target_date: "",
      },
      { mode: "create" },
    );

    expect(validResult.errors.title).toBeUndefined();
    expect(validResult.createPayload?.title).toBe(title120);

    const invalidResult = validateGoalForm(
      {
        title: title121,
        description: "",
        category: "mathematics",
        parent_goal_id: "",
        priority: "2",
        status: "active",
        target_date: "",
      },
      { mode: "create" },
    );

    expect(invalidResult.errors.title).toBe(
      "Title must be 120 characters or fewer.",
    );
    expect(invalidResult.createPayload).toBeUndefined();

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        data: [],
        meta: { limit: 50, offset: 0, total: 0 },
      }),
    );

    renderGoalsRoute();
    await screen.findByText("No goals yet");

    fireEvent.click(screen.getByRole("button", { name: "New Goal" }));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: title121 },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Goal" }));

    expect(
      await screen.findByText("Title must be 120 characters or fewer."),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
