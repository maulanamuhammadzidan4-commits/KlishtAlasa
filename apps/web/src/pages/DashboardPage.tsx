import { Link } from "react-router-dom";
import { CalendarDays } from "lucide-react";

import { PageHeader } from "@/components/layout";
import { Button } from "@/components/ui/button";
import {
  DashboardDetailPanel,
  RemindersPanel,
  TodayActivitiesPanel,
  TodoListPanel,
} from "@/features/dashboard";
import { useDocumentTitle } from "@/hooks/use-document-title";

/**
 * Main Dashboard route preserving the approved Alasa composition:
 * Today Activities, Reminders, To-do List in the primary column, and a
 * contextual Detail Panel on the right.
 */
export function DashboardPage() {
  useDocumentTitle("Dashboard");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Dashboard"
        badge="Bootstrap"
        description="Daily overview: activities, reminders, to-do list, and detail inspector"
        actions={
          <Link to="/schedule">
            <Button variant="outline" size="sm">
              <CalendarDays />
              Open Schedule
            </Button>
          </Link>
        }
      />

      <div className="min-h-0 flex-1 overflow-auto p-3.5">
        <div className="grid min-h-0 grid-cols-1 gap-3.5 lg:h-full lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-h-0 flex-col gap-3.5">
            <TodayActivitiesPanel />
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 md:grid-cols-2">
              <RemindersPanel />
              <TodoListPanel />
            </div>
          </div>

          <aside
            aria-label="Detail panel"
            className="min-h-0"
          >
            <DashboardDetailPanel />
          </aside>
        </div>
      </div>
    </div>
  );
}
