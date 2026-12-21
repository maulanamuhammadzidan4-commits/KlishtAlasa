import { useRef, type KeyboardEvent } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

import { useTheme } from "@/hooks/use-theme";
import { THEME_OPTIONS, type ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";

const THEME_META: Record<
  ThemePreference,
  { label: string; icon: typeof Sun }
> = {
  light: { label: "Light", icon: Sun },
  dark: { label: "Dark", icon: Moon },
  system: { label: "System", icon: Monitor },
};

export interface ThemeSelectorProps {
  className?: string;
}

/**
 * Accessible three-mode (Light / Dark / System) segmented radiogroup
 * rendered in the application shell.
 */
export function ThemeSelector({ className }: ThemeSelectorProps) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % THEME_OPTIONS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + THEME_OPTIONS.length) % THEME_OPTIONS.length;
    }

    if (nextIndex === null) {
      return;
    }

    event.preventDefault();
    const nextTheme = THEME_OPTIONS[nextIndex];
    setTheme(nextTheme);
    buttonRefs.current[nextIndex]?.focus();
  }

  return (
    <div className={cn("flex items-center justify-between gap-2 md:flex-col md:items-stretch md:gap-1.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <span
          id="theme-selector-label"
          className="text-[11px] font-medium text-muted-foreground"
        >
          Theme
        </span>
        <span className="hidden text-[10px] text-muted-foreground md:inline">
          {theme === "system"
            ? `Auto (${resolvedTheme === "dark" ? "Dark" : "Light"})`
            : resolvedTheme === "dark"
              ? "Dark"
              : "Light"}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-labelledby="theme-selector-label"
        className="grid grid-cols-3 gap-0.5 rounded-md border bg-muted p-0.5"
      >
        {THEME_OPTIONS.map((option, index) => {
          const { label, icon: Icon } = THEME_META[option];
          const isSelected = theme === option;
          const title =
            option === "system"
              ? `System theme (currently ${resolvedTheme})`
              : `${label} theme`;

          return (
            <button
              key={option}
              ref={(el) => {
                buttonRefs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={isSelected}
              title={title}
              onClick={() => setTheme(option)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={cn(
                "flex items-center justify-center gap-1 rounded-sm px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isSelected
                  ? "bg-background text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
