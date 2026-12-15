import type { GoalCategory, GoalPriority, GoalStatus } from "@/types/goals";

export const GOAL_CATEGORY_LABELS: Record<GoalCategory, string> = {
  mathematics: "Mathematics",
  english: "English",
  japanese: "Japanese",
  academic: "Academic",
  discipline: "Discipline",
};

export const GOAL_PRIORITY_LABELS: Record<GoalPriority, string> = {
  1: "P1 · High",
  2: "P2 · Medium",
  3: "P3 · Low",
};

export const GOAL_STATUS_LABELS: Record<GoalStatus, string> = {
  active: "Active",
  completed: "Completed",
  archived: "Archived",
};
