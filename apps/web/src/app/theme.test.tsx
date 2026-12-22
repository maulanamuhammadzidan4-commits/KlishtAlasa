import { act, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/app/providers";
import { appRoutes } from "@/app/router";
import { ThemeProvider } from "@/app/theme-provider";
import { ThemeSelector } from "@/components/layout";
import { useTheme } from "@/hooks/use-theme";
import { THEME_STORAGE_KEY } from "@/lib/theme";

interface MockMediaQueryController {
  setMatches: (nextMatches: boolean) => void;
}

function installMatchMediaMock(initialMatches: boolean): MockMediaQueryController {
  let matches = initialMatches;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();

  const mediaQueryList: MediaQueryList = {
    get matches() {
      return matches;
    },
    media: "(prefers-color-scheme: dark)",
    onchange: null,
    addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === "change" && typeof listener === "function") {
        listeners.add(listener as (event: MediaQueryListEvent) => void);
      }
    }),
    removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === "change" && typeof listener === "function") {
        listeners.delete(listener as (event: MediaQueryListEvent) => void);
      }
    }),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  };

  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => mediaQueryList),
  );

  return {
    setMatches(nextMatches: boolean) {
      matches = nextMatches;
      const event = {
        matches: nextMatches,
        media: "(prefers-color-scheme: dark)",
      } as MediaQueryListEvent;
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
}

function ThemeInspector() {
  const { theme, resolvedTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme-preference">{theme}</span>
      <span data-testid="resolved-theme">{resolvedTheme}</span>
      <ThemeSelector />
    </div>
  );
}

describe("Theme system", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
    delete document.documentElement.dataset.theme;
    document.documentElement.style.colorScheme = "";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
    delete document.documentElement.dataset.theme;
    document.documentElement.style.colorScheme = "";
  });

  it("defaults to light resolved theme when no preference or system dark override is present", () => {
    installMatchMediaMock(false);

    render(
      <ThemeProvider>
        <ThemeInspector />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("theme-preference")).toHaveTextContent("system");
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("light");
    expect(document.documentElement).not.toHaveClass("dark");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(screen.getByRole("radio", { name: "System" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("saves theme selection to localStorage and restores it on startup", () => {
    installMatchMediaMock(false);

    const { unmount } = render(
      <ThemeProvider>
        <ThemeInspector />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));

    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(screen.getByTestId("theme-preference")).toHaveTextContent("dark");
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");

    unmount();
    document.documentElement.classList.remove("dark");

    render(
      <ThemeProvider>
        <ThemeInspector />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("theme-preference")).toHaveTextContent("dark");
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(document.documentElement).toHaveClass("dark");
    expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("switches smoothly between Light, Dark, and System modes", () => {
    installMatchMediaMock(true);

    render(
      <ThemeProvider>
        <ThemeInspector />
      </ThemeProvider>,
    );

    // System with dark OS -> dark
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(document.documentElement).toHaveClass("dark");

    // Explicit Light overrides dark OS
    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("light");
    expect(document.documentElement).not.toHaveClass("dark");
    expect(screen.getByRole("radio", { name: "Light" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    // Explicit Dark
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(document.documentElement).toHaveClass("dark");

    // Back to System -> follows dark OS
    fireEvent.click(screen.getByRole("radio", { name: "System" }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("system");
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(document.documentElement).toHaveClass("dark");
  });

  it("reacts to OS color scheme changes only when System mode is active", () => {
    const mediaController = installMatchMediaMock(false);

    render(
      <ThemeProvider>
        <ThemeInspector />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("light");

    act(() => {
      mediaController.setMatches(true);
    });

    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(document.documentElement).toHaveClass("dark");

    // Switch to explicit Light, then flip OS preference back and forth
    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("light");

    act(() => {
      mediaController.setMatches(false);
    });
    act(() => {
      mediaController.setMatches(true);
    });

    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("light");
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("provides an accessible radiogroup with keyboard arrow navigation in AppShell", () => {
    installMatchMediaMock(false);

    const router = createMemoryRouter(appRoutes, {
      initialEntries: ["/"],
    });

    render(
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>,
    );

    const group = screen.getByRole("radiogroup", { name: "Theme" });
    expect(group).toBeInTheDocument();

    const lightRadio = screen.getByRole("radio", { name: "Light" });
    const darkRadio = screen.getByRole("radio", { name: "Dark" });
    const systemRadio = screen.getByRole("radio", { name: "System" });

    expect(systemRadio).toHaveAttribute("aria-checked", "true");

    // ArrowRight wraps from System -> Light
    systemRadio.focus();
    fireEvent.keyDown(systemRadio, { key: "ArrowRight" });
    expect(lightRadio).toHaveFocus();
    expect(lightRadio).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement).not.toHaveClass("dark");

    // ArrowRight moves Light -> Dark
    fireEvent.keyDown(lightRadio, { key: "ArrowRight" });
    expect(darkRadio).toHaveFocus();
    expect(darkRadio).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement).toHaveClass("dark");

    // ArrowLeft moves Dark -> Light
    fireEvent.keyDown(darkRadio, { key: "ArrowLeft" });
    expect(lightRadio).toHaveFocus();
    expect(lightRadio).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("throws a clear error if useTheme is used outside ThemeProvider", () => {
    function BrokenConsumer() {
      useTheme();
      return null;
    }

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<BrokenConsumer />)).toThrow(
      "useTheme must be used within a ThemeProvider.",
    );
    consoleSpy.mockRestore();
  });
});
