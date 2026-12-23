import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { AppProviders } from "@/app/providers";
import { appRoutes } from "@/app/router";
import { env } from "@/lib/env";

function renderRoute(initialEntry: string) {
  const memoryRouter = createMemoryRouter(appRoutes, {
    initialEntries: [initialEntry],
  });

  return render(
    <AppProviders>
      <RouterProvider router={memoryRouter} />
    </AppProviders>,
  );
}

describe("KlishtAlasa frontend bootstrap", () => {
  it("renders the Dashboard route with all approved layout sections", () => {
    renderRoute("/");

    expect(
      screen.getByRole("heading", { level: 1, name: "Dashboard" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Goals" })).toHaveAttribute(
      "href",
      "/goals",
    );
    expect(
      screen.getByRole("link", { name: "Activity Monitor" }),
    ).toHaveAttribute("href", "/activities");
    expect(
      screen.getByRole("link", { name: "Progress Tracker" }),
    ).toHaveAttribute("href", "/progress");
    expect(screen.getByRole("link", { name: "Policies" })).toHaveAttribute(
      "href",
      "/policies",
    );
    expect(
      screen.getByRole("link", { name: "AI Supervisor" }),
    ).toHaveAttribute("href", "/chat");
    expect(
      screen.getByRole("link", { name: "Open Activity Monitor" }),
    ).toHaveAttribute("href", "/activities");
    expect(
      screen.getByRole("link", { name: "Manage Goals" }),
    ).toHaveAttribute("href", "/goals");
    expect(screen.getByText("Today Activities")).toBeInTheDocument();
    expect(screen.getByText("Reminders")).toBeInTheDocument();
    expect(screen.getByText("To-do List")).toBeInTheDocument();
    expect(screen.getByText("Detail Panel")).toBeInTheDocument();
  });

  it("renders the Goals route", () => {
    renderRoute("/goals");

    expect(
      screen.getByRole("heading", { level: 1, name: "Goals" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Goal List")).toBeInTheDocument();
  });

  it("renders the Activity Monitor route", () => {
    renderRoute("/activities");

    expect(
      screen.getByRole("heading", { level: 1, name: "Activity Monitor" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Activity Summary")).toBeInTheDocument();
    expect(screen.getByText("Activity Events")).toBeInTheDocument();
  });

  it("renders the Schedule route with templates, timeline, and summary panels", () => {
    renderRoute("/schedule");

    expect(
      screen.getByRole("heading", { level: 1, name: "Schedule" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Templates")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Schedule" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Summary")).toBeInTheDocument();
  });

  it("renders the Progress Tracker route", () => {
    renderRoute("/progress");

    expect(
      screen.getByRole("heading", { level: 1, name: "Progress Tracker" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Progress Summary")).toBeInTheDocument();
    expect(screen.getByText("Achievement History")).toBeInTheDocument();
  });

  it("renders the Policies route", () => {
    renderRoute("/policies");

    expect(
      screen.getByRole("heading", { level: 1, name: "Policy Engine" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Policy Overview")).toBeInTheDocument();
    expect(screen.getByText("Restriction Policies")).toBeInTheDocument();
  });

  it("renders the AI Supervisor chat route", () => {
    renderRoute("/chat");

    expect(
      screen.getByRole("heading", { level: 1, name: "AI Supervisor" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Conversations")).toBeInTheDocument();
    expect(screen.getByText("Select a conversation")).toBeInTheDocument();
  });

  it("renders the fallback route for unknown paths", () => {
    renderRoute("/unknown-route");

    expect(
      screen.getByRole("heading", { level: 1, name: "Not Found" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Return to Dashboard" }),
    ).toHaveAttribute("href", "/");
  });

  it("defaults the backend API base URL to the local FastAPI v1 prefix", () => {
    expect(env.apiBaseUrl).toBe("http://127.0.0.1:8000/api/v1");
  });
});
