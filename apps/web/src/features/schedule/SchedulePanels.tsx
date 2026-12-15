import { BarChart3, CalendarClock, Layers } from "lucide-react";

import { EmptyPanelState, WorkspacePanel } from "@/components/layout";

/** Left panel: reusable study block and routine templates. */
export function ScheduleTemplatesPanel() {
  return (
    <WorkspacePanel
      title="Templates"
      subtitle="Study blocks & routine presets"
      badge="Placeholder"
      icon={<Layers className="h-3.5 w-3.5" />}
      className="h-full"
    >
      <EmptyPanelState
        icon={<Layers className="h-5 w-5" />}
        title="No templates configured"
        description="Reusable MEXT study block templates (Mathematics, English, Japanese) will be listed here."
        className="min-h-[220px]"
      />
    </WorkspacePanel>
  );
}

/** Center panel: main daily/weekly schedule timeline workspace. */
export function ScheduleTimelinePanel() {
  return (
    <WorkspacePanel
      title="Schedule"
      subtitle="Planned time blocks & task intervals"
      badge="Placeholder"
      icon={<CalendarClock className="h-3.5 w-3.5" />}
      className="h-full"
    >
      <EmptyPanelState
        icon={<CalendarClock className="h-5 w-5" />}
        title="Timeline workspace ready"
        description="Scheduled tasks and time-block intervals will render here once connected to the tasks contract."
        endpointHint="GET /api/v1/tasks"
        className="min-h-[320px]"
      />
    </WorkspacePanel>
  );
}

/** Right panel: schedule summary and category allocation overview. */
export function ScheduleSummaryPanel() {
  return (
    <WorkspacePanel
      title="Summary"
      subtitle="Planned allocation & evidence split"
      badge="Placeholder"
      icon={<BarChart3 className="h-3.5 w-3.5" />}
      className="h-full"
    >
      <EmptyPanelState
        icon={<BarChart3 className="h-5 w-5" />}
        title="No summary computed"
        description="Planned study duration and category balance will summarize here without equating time to mastery."
        endpointHint="GET /api/v1/activities/summary"
        className="min-h-[220px]"
      />
    </WorkspacePanel>
  );
}
