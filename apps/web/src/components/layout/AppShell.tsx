import type { ReactNode } from "react";
import { NavLink, Outlet } from "react-router-dom";
import {
  Activity,
  CalendarDays,
  LayoutDashboard,
  MessageSquare,
  Shield,
  Target,
  Trophy,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ThemeSelector } from "@/components/layout/ThemeSelector";
import { env } from "@/lib/env";
import { cn } from "@/lib/utils";

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}

const PRIMARY_NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/goals", label: "Goals", icon: Target },
  { to: "/activities", label: "Activity Monitor", icon: Activity },
  { to: "/progress", label: "Progress Tracker", icon: Trophy },
  { to: "/policies", label: "Policies", icon: Shield },
  { to: "/schedule", label: "Schedule", icon: CalendarDays },
  { to: "/chat", label: "AI Supervisor", icon: MessageSquare },
];

export interface AppShellProps {
  children: ReactNode;
}

/**
 * Primary application shell preserving the approved KlishtAlasa composition:
 * persistent navigation sidebar on the left and a dedicated workspace viewport.
 */
export function AppShell({ children }: AppShellProps) {
  return (
    <div className="flex h-full min-h-screen w-full flex-col bg-background text-foreground md:flex-row">
      <aside
        aria-label="Primary navigation"
        className="flex shrink-0 flex-col border-b bg-card md:w-56 md:border-b-0 md:border-r"
      >
        <div className="flex h-12 items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-primary text-[11px] font-bold text-primary-foreground">
              KA
            </div>
            <div className="leading-tight">
              <div className="text-sm font-semibold tracking-tight">
                KlishtAlasa
              </div>
              <div className="text-[11px] text-muted-foreground">
                MEXT Senshu Prep
              </div>
            </div>
          </div>
          <Badge variant="outline" className="md:hidden">
            Local
          </Badge>
        </div>

        <Separator />

        <nav className="flex flex-row gap-1 overflow-x-auto px-2 py-2 md:flex-1 md:flex-col md:py-3">
          <div className="hidden px-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground md:block">
            Workspace
          </div>
          {PRIMARY_NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="border-t px-3 py-2 md:py-2.5">
          <ThemeSelector />
          <div className="mt-2.5 hidden border-t pt-2.5 md:block">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted-foreground">
                Local Workspace
              </span>
              <Badge variant="muted">v0.1.0</Badge>
            </div>
            <p
              className="mt-1 truncate font-mono text-[10px] text-muted-foreground"
              title={env.apiBaseUrl}
            >
              API: {env.apiBaseUrl}
            </p>
          </div>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {children}
      </main>
    </div>
  );
}

/** Route-level layout wrapper rendering the active child route inside AppShell. */
export function AppShellLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
