import { Link } from "react-router-dom";
import { LayoutDashboard } from "lucide-react";

import { PageHeader } from "@/components/layout";
import { Button } from "@/components/ui/button";
import {
  ScheduleSummaryPanel,
  ScheduleTemplatesPanel,
  ScheduleTimelinePanel,
} from "@/features/schedule";
import { useDocumentTitle } from "@/hooks/use-document-title";

/**
 * Schedule / Timeline route preserving the approved three-column composition:
 * Templates on the left, Schedule timeline in the center, Summary on the right.
 */
export function SchedulePage() {
  useDocumentTitle("Schedule");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Schedule"
        badge="Bootstrap"
        description="Timeline planner: templates, schedule grid, and summary"
        actions={
          <Link to="/">
            <Button variant="outline" size="sm">
              <LayoutDashboard />
              Back to Dashboard
            </Button>
          </Link>
        }
      />

      <div className="min-h-0 flex-1 overflow-auto p-3.5">
        <div className="grid min-h-0 grid-cols-1 gap-3.5 lg:h-full lg:grid-cols-[240px_minmax(0,1fr)_280px] xl:grid-cols-[260px_minmax(0,1fr)_300px]">
          <section aria-label="Schedule templates" className="min-h-0">
            <ScheduleTemplatesPanel />
          </section>

          <section aria-label="Schedule timeline" className="min-h-0">
            <ScheduleTimelinePanel />
          </section>

          <aside aria-label="Schedule summary" className="min-h-0">
            <ScheduleSummaryPanel />
          </aside>
        </div>
      </div>
    </div>
  );
}
