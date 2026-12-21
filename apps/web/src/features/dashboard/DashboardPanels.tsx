import { Link } from "react-router-dom";
import { Activity, Bell, CheckSquare, PanelRight } from "lucide-react";

import { EmptyPanelState, WorkspacePanel } from "@/components/layout";
import { Button } from "@/components/ui/button";

/** Placeholder panel for observed Today Activities (browser & study sessions). */
export function TodayActivitiesPanel() {
  return (
    <WorkspacePanel
      title="Today Activities"
      subtitle="Observed browser and focus sessions"
      badge="Placeholder"
      icon={<Activity className="h-3.5 w-3.5" />}
      actions={
        <Link to="/activities">
          <Button variant="ghost" size="sm">
            Open Activity Monitor
          </Button>
        </Link>
      }
    >
      <EmptyPanelState
        icon={<Activity className="h-5 w-5" />}
        title="No activity stream connected"
        description="Browser-only activity summaries and session logs will render here once connected to the backend API."
        endpointHint="GET /api/v1/activities"
      />
    </WorkspacePanel>
  );
}

/** Placeholder panel for scheduled reminders and due deadlines. */
export function RemindersPanel() {
  return (
    <WorkspacePanel
      title="Reminders"
      subtitle="Upcoming scheduled prompts and due targets"
      badge="Placeholder"
      icon={<Bell className="h-3.5 w-3.5" />}
    >
      <EmptyPanelState
        icon={<Bell className="h-5 w-5" />}
        title="No reminders loaded"
        description="Time-sensitive task reminders and policy prompts will appear here after task integration."
        endpointHint="GET /api/v1/tasks"
      />
    </WorkspacePanel>
  );
}

/** Placeholder panel for the daily MEXT preparation To-do List. */
export function TodoListPanel() {
  return (
    <WorkspacePanel
      title="To-do List"
      subtitle="Actionable tasks linked to preparation goals"
      badge="Placeholder"
      icon={<CheckSquare className="h-3.5 w-3.5" />}
      actions={
        <Link to="/goals">
          <Button variant="ghost" size="sm">
            Manage Goals
          </Button>
        </Link>
      }
    >
      <EmptyPanelState
        icon={<CheckSquare className="h-5 w-5" />}
        title="No tasks loaded"
        description="Goal-linked and standalone tasks will appear here with status transitions in Milestone 2."
        endpointHint="GET /api/v1/goals · GET /api/v1/tasks"
      />
    </WorkspacePanel>
  );
}

/** Placeholder right-side inspector panel for selected item context. */
export function DashboardDetailPanel() {
  return (
    <WorkspacePanel
      title="Detail Panel"
      subtitle="Contextual inspector & AI Supervisor notes"
      badge="Placeholder"
      icon={<PanelRight className="h-3.5 w-3.5" />}
      className="h-full"
    >
      <EmptyPanelState
        icon={<PanelRight className="h-5 w-5" />}
        title="Select an item to inspect"
        description="Task details, activity classification controls, and pending AI recommendations will display in this panel."
        className="min-h-[240px]"
      />
    </WorkspacePanel>
  );
}
