import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appRoutes } from "@/app/router";
import { ThemeProvider } from "@/app/theme-provider";
import { ChatMarkdown } from "@/features/chat/ChatMarkdown";
import { describeChatError } from "@/features/chat/errors";
import { safeUrlTransform } from "@/features/chat/utils";
import { ApiClientError } from "@/lib/api-client";
import type { ChatMessage, Conversation } from "@/types/chat";

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function renderChatRoute() {
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter(appRoutes, {
    initialEntries: ["/chat"],
  });

  return render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

const CONV_1: Conversation = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "Week 3 algebra plan",
  created_at: "2026-12-22T08:00:00Z",
  updated_at: "2026-12-22T09:15:00Z",
};

const CONV_UNTITLED: Conversation = {
  id: "22222222-2222-4222-8222-222222222222",
  title: null,
  created_at: "2026-12-22T10:00:00Z",
  updated_at: "2026-12-22T10:00:00Z",
};

const USER_MSG: ChatMessage = {
  id: "aaaa1111-1111-4111-8111-111111111111",
  seq: 1,
  role: "user",
  content: "How should I split this week between algebra and Japanese?",
  created_at: "2026-12-22T09:00:00Z",
};

const ASSISTANT_MSG: ChatMessage = {
  id: "bbbb2222-2222-4222-8222-222222222222",
  seq: 2,
  role: "assistant",
  content: "Focus mornings on quadratic equations [S1] and evenings on kanji [S2].",
  created_at: "2026-12-22T09:00:05Z",
  grounding: "documents",
  citations: [
    {
      label: "S1",
      source_id: "src-1",
      source_title: "Algebra notes",
      chunk_id: "chk-1",
      locator: "page 3",
    },
    {
      label: "S2",
      source_id: "src-2",
      source_title: "Kanji checklist",
      chunk_id: "chk-2",
      locator: null,
    },
  ],
  context_used: {
    goals: 3,
    activity_days: null,
    source_chunks: 4,
  },
  model: "openai/gpt-oss-120b",
  usage: {
    prompt_tokens: 812,
    completion_tokens: 190,
    total_tokens: 1002,
    reported_by: "provider",
  },
};

describe("AI Supervisor Chat UI", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("renders loading and empty state when backend returns no conversations", async () => {
    let resolveList!: (response: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveList = resolve;
        }),
    );

    renderChatRoute();

    expect(screen.getByText("Loading conversations…")).toBeInTheDocument();

    resolveList(
      jsonResponse({
        data: [],
        meta: { limit: 50, offset: 0, total: 0 },
      }),
    );

    expect(await screen.findByText("No conversations yet")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/api/v1/conversations?limit=50&offset=0",
      expect.any(Object),
    );
  });

  it("renders error state with retry when conversation list fetch fails", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: {
              code: "INTERNAL_ERROR",
              message: "Database unavailable.",
            },
          },
          500,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [CONV_1],
          meta: { limit: 50, offset: 0, total: 1 },
        }),
      );

    renderChatRoute();

    expect(
      await screen.findByText("Unable to load conversations"),
    ).toBeInTheDocument();
    expect(screen.getByText("Database unavailable.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Week 3 algebra plan")).toBeInTheDocument();
  });

  it("creates a conversation with an optional title and loads its detail and messages", async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.endsWith("/conversations?limit=50&offset=0") && method === "GET") {
        return jsonResponse({
          data: [],
          meta: { limit: 50, offset: 0, total: 0 },
        });
      }
      if (url.endsWith("/conversations") && method === "POST") {
        expect(JSON.parse(String(init?.body))).toEqual({
          title: "Exam review",
        });
        return jsonResponse(
          {
            data: {
              ...CONV_1,
              title: "Exam review",
            },
          },
          201,
        );
      }
      if (url.endsWith(`/conversations/${CONV_1.id}`) && method === "GET") {
        return jsonResponse({
          data: {
            ...CONV_1,
            title: "Exam review",
          },
        });
      }
      if (
        url.endsWith(`/conversations/${CONV_1.id}/messages?limit=100&offset=0`) &&
        method === "GET"
      ) {
        return jsonResponse({
          data: [],
          meta: { limit: 100, offset: 0, total: 0 },
        });
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderChatRoute();
    await screen.findByText("No conversations yet");

    fireEvent.click(screen.getByRole("button", { name: "New Conversation" }));
    fireEvent.change(screen.getByLabelText("Conversation title (optional)"), {
      target: { value: "  Exam review  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    expect(await screen.findByText("No messages yet")).toBeInTheDocument();
    expect(screen.getByText("Exam review")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `http://127.0.0.1:8000/api/v1/conversations/${CONV_1.id}`,
      expect.any(Object),
    );
  });

  it("shows an error alert when creating a conversation fails", async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.endsWith("/conversations?limit=50&offset=0") && method === "GET") {
        return jsonResponse({
          data: [],
          meta: { limit: 50, offset: 0, total: 0 },
        });
      }
      if (url.endsWith("/conversations") && method === "POST") {
        return jsonResponse(
          {
            error: {
              code: "INTERNAL_ERROR",
              message: "Could not create conversation.",
            },
          },
          500,
        );
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderChatRoute();
    await screen.findByText("No conversations yet");

    fireEvent.click(screen.getByRole("button", { name: "New Conversation" }));
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    expect(
      await screen.findByText("Unable to create conversation"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Could not create conversation."),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("Conversation title (optional)"),
    ).toBeInTheDocument();
  });

  it("displays distinct user and assistant messages with model, usage, context, and citations", async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.endsWith("/conversations?limit=50&offset=0") && method === "GET") {
        return jsonResponse({
          data: [CONV_1, CONV_UNTITLED],
          meta: { limit: 50, offset: 0, total: 2 },
        });
      }
      if (url.endsWith(`/conversations/${CONV_1.id}`) && method === "GET") {
        return jsonResponse({ data: CONV_1 });
      }
      if (
        url.endsWith(`/conversations/${CONV_1.id}/messages?limit=100&offset=0`) &&
        method === "GET"
      ) {
        return jsonResponse({
          data: [USER_MSG, ASSISTANT_MSG],
          meta: { limit: 100, offset: 0, total: 2 },
        });
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderChatRoute();

    expect(
      await screen.findByText("Untitled conversation"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Week 3 algebra plan/ }));

    const userArticle = await screen.findByRole("article", {
      name: "User message",
    });
    const assistantArticle = await screen.findByRole("article", {
      name: "Assistant message",
    });

    expect(userArticle).toHaveAttribute("data-role", "user");
    expect(within(userArticle).getByText(USER_MSG.content)).toBeInTheDocument();

    expect(assistantArticle).toHaveAttribute("data-role", "assistant");
    expect(
      within(assistantArticle).getByText(ASSISTANT_MSG.content),
    ).toBeInTheDocument();
    expect(
      within(assistantArticle).getByText("openai/gpt-oss-120b"),
    ).toBeInTheDocument();
    expect(
      within(assistantArticle).getByText("Grounded in documents"),
    ).toBeInTheDocument();
    expect(
      within(assistantArticle).getByText("Context: 3 active goals, 4 excerpts"),
    ).toBeInTheDocument();
    expect(
      within(assistantArticle).getByText("1,002 tokens"),
    ).toBeInTheDocument();

    const citationsRegion = within(assistantArticle).getByLabelText("Citations");
    expect(within(citationsRegion).getByText("[S1]")).toBeInTheDocument();
    expect(within(citationsRegion).getByText("Algebra notes")).toBeInTheDocument();
    expect(within(citationsRegion).getByText("(page 3)")).toBeInTheDocument();
    expect(within(citationsRegion).getByText("[S2]")).toBeInTheDocument();
    expect(
      within(citationsRegion).getByText("Kanji checklist"),
    ).toBeInTheDocument();
  });

  it("sends a message via Enter and displays the returned AI response while Shift+Enter adds a newline", async () => {
    let sent = false;
    let resolveSend!: (response: Response) => void;

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.endsWith("/conversations?limit=50&offset=0") && method === "GET") {
        return jsonResponse({
          data: [sent ? CONV_1 : CONV_UNTITLED],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      if (
        url.endsWith(`/conversations/${CONV_UNTITLED.id}`) &&
        method === "GET"
      ) {
        return jsonResponse({
          data: sent
            ? { ...CONV_UNTITLED, title: "How should I split this week?" }
            : CONV_UNTITLED,
        });
      }
      if (
        url.endsWith(
          `/conversations/${CONV_UNTITLED.id}/messages?limit=100&offset=0`,
        ) &&
        method === "GET"
      ) {
        return jsonResponse({
          data: sent ? [USER_MSG, ASSISTANT_MSG] : [],
          meta: { limit: 100, offset: 0, total: sent ? 2 : 0 },
        });
      }
      if (
        url.endsWith(`/conversations/${CONV_UNTITLED.id}/messages`) &&
        method === "POST"
      ) {
        expect(JSON.parse(String(init?.body))).toEqual({
          content: "Line 1\nLine 2",
          activity_days: 7,
        });
        return new Promise<Response>((resolve) => {
          resolveSend = resolve;
        });
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderChatRoute();
    fireEvent.click(
      await screen.findByRole("button", { name: /Untitled conversation/ }),
    );
    await screen.findByText("No messages yet");

    const contextSelect = screen.getByLabelText("Activity context");
    expect(contextSelect).toHaveValue("7");
    expect(
      screen.getByText(/aggregated 7-day summary/i),
    ).toBeInTheDocument();

    const textarea = screen.getByLabelText("Message");
    fireEvent.change(textarea, { target: { value: "Line 1" } });
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "POST"),
    ).toBe(false);

    fireEvent.change(textarea, { target: { value: "Line 1\nLine 2" } });
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
    // Synchronous rapid duplicate submit before React re-renders must be ignored.
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });

    expect(
      await screen.findByText("AI sedang memproses..."),
    ).toBeInTheDocument();
    // Clicking the disabled Sending button while pending must also be ignored.
    fireEvent.click(screen.getByRole("button", { name: /Sending/ }));
    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
    ).toHaveLength(1);

    sent = true;
    resolveSend(
      jsonResponse(
        {
          data: {
            user_message: USER_MSG,
            assistant_message: ASSISTANT_MSG,
          },
        },
        201,
      ),
    );

    expect(await screen.findByText(ASSISTANT_MSG.content)).toBeInTheDocument();
    expect(
      screen.queryByText("AI sedang memproses..."),
    ).not.toBeInTheDocument();
    expect(textarea).toHaveValue("");
  });

  it("supports Off, 14-day, and 30-day activity context selections and reflects backend context metadata", async () => {
    const sentBodies: Array<Record<string, unknown>> = [];
    let history: ChatMessage[] = [];

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.endsWith("/conversations?limit=50&offset=0") && method === "GET") {
        return jsonResponse({
          data: [CONV_1],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      if (url.endsWith(`/conversations/${CONV_1.id}`) && method === "GET") {
        return jsonResponse({ data: CONV_1 });
      }
      if (
        url.endsWith(`/conversations/${CONV_1.id}/messages?limit=100&offset=0`) &&
        method === "GET"
      ) {
        return jsonResponse({
          data: history,
          meta: { limit: 100, offset: 0, total: history.length },
        });
      }
      if (
        url.endsWith(`/conversations/${CONV_1.id}/messages`) &&
        method === "POST"
      ) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        sentBodies.push(body);
        const turn = sentBodies.length;
        const userMsg: ChatMessage = {
          id: `u-${turn}`,
          seq: turn * 2 - 1,
          role: "user",
          content: String(body.content),
          created_at: "2026-12-22T09:10:00Z",
        };
        const assistantMsg: ChatMessage = {
          id: `a-${turn}`,
          seq: turn * 2,
          role: "assistant",
          content: `Reply ${turn}`,
          created_at: "2026-12-22T09:10:02Z",
          grounding: "general",
          citations: [],
          context_used: {
            goals: 1,
            activity_days:
              typeof body.activity_days === "number" ? body.activity_days : null,
            source_chunks: 0,
          },
          model: "openai/gpt-oss-120b",
          usage: null,
        };
        history = [...history, userMsg, assistantMsg];
        return jsonResponse(
          {
            data: {
              user_message: userMsg,
              assistant_message: assistantMsg,
            },
          },
          201,
        );
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderChatRoute();
    fireEvent.click(
      await screen.findByRole("button", { name: /Week 3 algebra plan/ }),
    );
    await screen.findByText("No messages yet");

    const select = screen.getByLabelText("Activity context");
    const textarea = screen.getByLabelText("Message");

    // Switch to Off -> activity_days omitted.
    fireEvent.change(select, { target: { value: "" } });
    expect(
      screen.getByText("Activity summary is not sent to the AI provider."),
    ).toBeInTheDocument();
    fireEvent.change(textarea, { target: { value: "No activity please" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Reply 1");

    // Switch to 14 days -> persists for subsequent messages until changed.
    fireEvent.change(select, { target: { value: "14" } });
    fireEvent.change(textarea, { target: { value: "14 day check" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Reply 2");

    fireEvent.change(textarea, { target: { value: "Follow up still 14 days" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Reply 3");

    // Switch to 30 days.
    fireEvent.change(select, { target: { value: "30" } });
    fireEvent.change(textarea, { target: { value: "30 day review" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("Reply 4");

    expect(sentBodies).toEqual([
      { content: "No activity please" },
      { content: "14 day check", activity_days: 14 },
      { content: "Follow up still 14 days", activity_days: 14 },
      { content: "30 day review", activity_days: 30 },
    ]);

    expect(
      screen.getByText("Context: 1 active goal"),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText("Context: 1 active goal, 14d activity summary"),
    ).toHaveLength(2);
    expect(
      screen.getByText("Context: 1 active goal, 30d activity summary"),
    ).toBeInTheDocument();
  });

  it("hides the pending indicator on failure and when switching conversations", async () => {
    let resolveFirst!: (response: Response) => void;

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.endsWith("/conversations?limit=50&offset=0") && method === "GET") {
        return jsonResponse({
          data: [CONV_1, CONV_UNTITLED],
          meta: { limit: 50, offset: 0, total: 2 },
        });
      }
      if (url.endsWith(`/conversations/${CONV_1.id}`) && method === "GET") {
        return jsonResponse({ data: CONV_1 });
      }
      if (
        url.endsWith(`/conversations/${CONV_UNTITLED.id}`) &&
        method === "GET"
      ) {
        return jsonResponse({ data: CONV_UNTITLED });
      }
      if (
        url.endsWith(`/conversations/${CONV_1.id}/messages?limit=100&offset=0`) &&
        method === "GET"
      ) {
        return jsonResponse({
          data: [],
          meta: { limit: 100, offset: 0, total: 0 },
        });
      }
      if (
        url.endsWith(
          `/conversations/${CONV_UNTITLED.id}/messages?limit=100&offset=0`,
        ) &&
        method === "GET"
      ) {
        return jsonResponse({
          data: [],
          meta: { limit: 100, offset: 0, total: 0 },
        });
      }
      if (
        url.endsWith(`/conversations/${CONV_1.id}/messages`) &&
        method === "POST"
      ) {
        return new Promise<Response>((resolve) => {
          resolveFirst = resolve;
        });
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderChatRoute();
    fireEvent.click(
      await screen.findByRole("button", { name: /Week 3 algebra plan/ }),
    );
    await screen.findByText("No messages yet");

    fireEvent.change(screen.getByLabelText("Message"), {
      target: { value: "Will fail" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(
      await screen.findByText("AI sedang memproses..."),
    ).toBeInTheDocument();

    // Switching conversations must not leak the pending indicator into the new thread.
    fireEvent.click(
      screen.getByRole("button", { name: /Untitled conversation/ }),
    );
    await screen.findByText("No messages yet");
    expect(
      screen.queryByText("AI sedang memproses..."),
    ).not.toBeInTheDocument();

    // Switching back and failing clears the indicator cleanly.
    fireEvent.click(
      screen.getByRole("button", { name: /Week 3 algebra plan/ }),
    );
    resolveFirst(
      jsonResponse(
        {
          error: {
            code: "AI_PROVIDER_TIMEOUT",
            message: "The AI provider did not respond in time.",
          },
        },
        504,
      ),
    );
    await waitFor(() => {
      expect(
        screen.queryByText("AI sedang memproses..."),
      ).not.toBeInTheDocument();
    });
  });

  it("renders assistant Markdown safely (headings, lists, tables, code blocks, safe links) and keeps user messages plain text", async () => {
    const markdownAssistant: ChatMessage = {
      id: "md-1",
      seq: 2,
      role: "assistant",
      content: [
        "# Weekly Summary",
        "",
        "Focus on **math** and *kanji*.",
        "",
        "> Stay consistent every day.",
        "",
        "- Item A",
        "- Item B",
        "",
        "1. First",
        "2. Second",
        "",
        "| Category | Minutes |",
        "| --- | --- |",
        "| Learning | 75 |",
        "",
        "Use `pomodoro` blocks:",
        "",
        "```ts",
        "const session = 25;",
        "```",
        "",
        "[Safe link](https://example.com) and [Unsafe link](javascript:alert(1))",
        "",
        '<script>window.__xss = true;</script><img src="x" onerror="alert(1)" />',
      ].join("\n"),
      created_at: "2026-12-22T09:15:00Z",
      grounding: "general",
      citations: [],
      context_used: { goals: 1, activity_days: 7, source_chunks: 0 },
      model: "openai/gpt-oss-120b",
      usage: null,
    };
    const plainUser: ChatMessage = {
      id: "u-plain",
      seq: 1,
      role: "user",
      content: "# Not a heading **literal**",
      created_at: "2026-12-22T09:14:55Z",
    };

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.endsWith("/conversations?limit=50&offset=0") && method === "GET") {
        return jsonResponse({
          data: [CONV_1],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      if (url.endsWith(`/conversations/${CONV_1.id}`) && method === "GET") {
        return jsonResponse({ data: CONV_1 });
      }
      if (
        url.endsWith(`/conversations/${CONV_1.id}/messages?limit=100&offset=0`) &&
        method === "GET"
      ) {
        return jsonResponse({
          data: [plainUser, markdownAssistant],
          meta: { limit: 100, offset: 0, total: 2 },
        });
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderChatRoute();
    fireEvent.click(
      await screen.findByRole("button", { name: /Week 3 algebra plan/ }),
    );

    const userArticle = await screen.findByRole("article", {
      name: "User message",
    });
    expect(
      within(userArticle).getByText("# Not a heading **literal**"),
    ).toBeInTheDocument();
    expect(within(userArticle).queryByRole("heading")).not.toBeInTheDocument();

    const assistantArticle = await screen.findByRole("article", {
      name: "Assistant message",
    });
    expect(
      within(assistantArticle).getByRole("heading", { name: "Weekly Summary" }),
    ).toBeInTheDocument();
    expect(
      within(assistantArticle).getByText("math").tagName,
    ).toBe("STRONG");
    expect(
      within(assistantArticle).getByText("kanji").tagName,
    ).toBe("EM");
    expect(
      within(assistantArticle).getByText("Stay consistent every day."),
    ).toBeInTheDocument();
    expect(within(assistantArticle).getByText("Item A")).toBeInTheDocument();
    expect(within(assistantArticle).getByText("First")).toBeInTheDocument();
    expect(within(assistantArticle).getByRole("table")).toBeInTheDocument();
    expect(within(assistantArticle).getByText("Learning")).toBeInTheDocument();
    expect(within(assistantArticle).getByText("75")).toBeInTheDocument();
    expect(within(assistantArticle).getByText("pomodoro").tagName).toBe("CODE");
    expect(
      within(assistantArticle).getByText("const session = 25;").tagName,
    ).toBe("CODE");

    const safeLink = within(assistantArticle).getByRole("link", {
      name: "Safe link",
    });
    expect(safeLink).toHaveAttribute("href", "https://example.com/");
    expect(safeLink).toHaveAttribute("target", "_blank");
    expect(safeLink).toHaveAttribute("rel", "noopener noreferrer");

    expect(
      within(assistantArticle).queryByRole("link", { name: "Unsafe link" }),
    ).not.toBeInTheDocument();
    expect(
      within(assistantArticle).getByText("Unsafe link"),
    ).toBeInTheDocument();

    // Raw HTML is never executed or mounted as DOM elements.
    expect(assistantArticle.querySelector("script")).toBeNull();
    expect(assistantArticle.querySelector("img")).toBeNull();
    expect((window as unknown as { __xss?: boolean }).__xss).toBeUndefined();
    expect(
      within(assistantArticle).getByText("Context: 1 active goal, 7d activity summary"),
    ).toBeInTheDocument();
  });

  it("handles AI_DISABLED gracefully without inserting fake history or losing draft", async () => {
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.endsWith("/conversations?limit=50&offset=0") && method === "GET") {
        return jsonResponse({
          data: [CONV_1],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      if (url.endsWith(`/conversations/${CONV_1.id}`) && method === "GET") {
        return jsonResponse({ data: CONV_1 });
      }
      if (
        url.endsWith(`/conversations/${CONV_1.id}/messages?limit=100&offset=0`) &&
        method === "GET"
      ) {
        return jsonResponse({
          data: [],
          meta: { limit: 100, offset: 0, total: 0 },
        });
      }
      if (
        url.endsWith(`/conversations/${CONV_1.id}/messages`) &&
        method === "POST"
      ) {
        return jsonResponse(
          {
            error: {
              code: "AI_DISABLED",
              message:
                "External AI is disabled. Set KLISHTALASA_AI_ENABLED=true to enable it. Goals and Activity Monitor are unaffected.",
            },
          },
          503,
        );
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderChatRoute();
    fireEvent.click(
      await screen.findByRole("button", { name: /Week 3 algebra plan/ }),
    );
    await screen.findByText("No messages yet");

    const textarea = screen.getByLabelText("Message");
    fireEvent.change(textarea, { target: { value: "Draft question" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("AI Supervisor is disabled")).toBeInTheDocument();
    expect(
      within(alert).queryByRole("button", { name: "Retry" }),
    ).not.toBeInTheDocument();
    expect(textarea).toHaveValue("Draft question");
    expect(screen.getByText("No messages yet")).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  it("handles retryable provider errors like AI_RATE_LIMITED with Retry-After and preserves draft", async () => {
    let attempts = 0;

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.endsWith("/conversations?limit=50&offset=0") && method === "GET") {
        return jsonResponse({
          data: [CONV_1],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      if (url.endsWith(`/conversations/${CONV_1.id}`) && method === "GET") {
        return jsonResponse({ data: CONV_1 });
      }
      if (
        url.endsWith(`/conversations/${CONV_1.id}/messages?limit=100&offset=0`) &&
        method === "GET"
      ) {
        return jsonResponse({
          data: attempts > 1 ? [USER_MSG, ASSISTANT_MSG] : [],
          meta: { limit: 100, offset: 0, total: attempts > 1 ? 2 : 0 },
        });
      }
      if (
        url.endsWith(`/conversations/${CONV_1.id}/messages`) &&
        method === "POST"
      ) {
        attempts += 1;
        if (attempts === 1) {
          return jsonResponse(
            {
              error: {
                code: "AI_RATE_LIMITED",
                message:
                  "The AI provider is rate limiting requests. Try again later.",
              },
            },
            429,
            { "Retry-After": "12" },
          );
        }
        return jsonResponse(
          {
            data: {
              user_message: USER_MSG,
              assistant_message: ASSISTANT_MSG,
            },
          },
          201,
        );
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderChatRoute();
    fireEvent.click(
      await screen.findByRole("button", { name: /Week 3 algebra plan/ }),
    );
    await screen.findByText("No messages yet");

    const textarea = screen.getByLabelText("Message");
    fireEvent.change(textarea, { target: { value: "Retry me" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    const alert = await screen.findByRole("alert");
    expect(
      within(alert).getByText("AI provider rate limited"),
    ).toBeInTheDocument();
    expect(
      within(alert).getByText("Wait about 12 seconds before retrying."),
    ).toBeInTheDocument();
    expect(textarea).toHaveValue("Retry me");

    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText(ASSISTANT_MSG.content)).toBeInTheDocument();
    });
    expect(textarea).toHaveValue("");
  });

  it("renders message history error state with retry", async () => {
    let messageCalls = 0;

    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.endsWith("/conversations?limit=50&offset=0") && method === "GET") {
        return jsonResponse({
          data: [CONV_1],
          meta: { limit: 50, offset: 0, total: 1 },
        });
      }
      if (url.endsWith(`/conversations/${CONV_1.id}`) && method === "GET") {
        return jsonResponse({ data: CONV_1 });
      }
      if (
        url.endsWith(`/conversations/${CONV_1.id}/messages?limit=100&offset=0`) &&
        method === "GET"
      ) {
        messageCalls += 1;
        if (messageCalls === 1) {
          return jsonResponse(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "Could not read messages.",
              },
            },
            500,
          );
        }
        return jsonResponse({
          data: [USER_MSG],
          meta: { limit: 100, offset: 0, total: 1 },
        });
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderChatRoute();
    fireEvent.click(
      await screen.findByRole("button", { name: /Week 3 algebra plan/ }),
    );

    expect(
      await screen.findByText("Unable to load messages"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText(USER_MSG.content)).toBeInTheDocument();
  });

  it("maps documented backend AI and conversation errors accurately", () => {
    const cases: Array<{
      code: string;
      status: number;
      expectedTitle: string;
      retryable: boolean;
      retryAfter?: string;
    }> = [
      {
        code: "AI_DISABLED",
        status: 503,
        expectedTitle: "AI Supervisor is disabled",
        retryable: false,
      },
      {
        code: "AI_PROVIDER_NOT_CONFIGURED",
        status: 503,
        expectedTitle: "AI provider not configured",
        retryable: false,
      },
      {
        code: "AI_PROVIDER_AUTH_FAILED",
        status: 502,
        expectedTitle: "AI provider authentication failed",
        retryable: false,
      },
      {
        code: "AI_PROVIDER_TIMEOUT",
        status: 504,
        expectedTitle: "AI provider timed out",
        retryable: true,
      },
      {
        code: "AI_PROVIDER_UNAVAILABLE",
        status: 502,
        expectedTitle: "AI provider unavailable",
        retryable: true,
      },
      {
        code: "AI_INVALID_RESPONSE",
        status: 502,
        expectedTitle: "Unusable AI response",
        retryable: true,
      },
      {
        code: "AI_PROVIDER_REJECTED_INPUT",
        status: 502,
        expectedTitle: "Message rejected by AI provider",
        retryable: false,
      },
      {
        code: "SOURCE_NOT_READY",
        status: 409,
        expectedTitle: "Selected source is not ready",
        retryable: true,
      },
      {
        code: "CONFLICT",
        status: 409,
        expectedTitle: "Conversation updated concurrently",
        retryable: true,
      },
      {
        code: "NETWORK_ERROR",
        status: 0,
        expectedTitle: "API server unreachable",
        retryable: true,
      },
    ];

    for (const item of cases) {
      const result = describeChatError(
        new ApiClientError(
          item.status,
          { code: item.code, message: "Safe message." },
          item.retryAfter,
        ),
      );
      expect(result.title).toBe(item.expectedTitle);
      expect(result.retryable).toBe(item.retryable);
    }
  });

  it("sanitizes unsafe link schemes in ChatMarkdown", () => {
    expect(safeUrlTransform("https://example.com/guide")).toBe(
      "https://example.com/guide",
    );
    expect(safeUrlTransform("mailto:test@example.com")).toBe(
      "mailto:test@example.com",
    );
    expect(safeUrlTransform("#section")).toBe("#section");
    expect(safeUrlTransform("javascript:alert(1)")).toBe("");
    expect(safeUrlTransform("data:text/html,<script>alert(1)</script>")).toBe(
      "",
    );
    expect(safeUrlTransform("vbscript:msgbox(1)")).toBe("");

    const { container } = render(
      <ChatMarkdown content="[data](data:text/html,hi)" />,
    );
    expect(container.querySelector("a")).toBeNull();
    expect(screen.getByText("data")).toBeInTheDocument();
  });
});
