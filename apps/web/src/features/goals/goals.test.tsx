import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appRoutes } from "@/app/router";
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
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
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

    // Archive goal with confirmation
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Archive" }));

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Archive" }),
      ).not.toBeInTheDocument();
    });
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
