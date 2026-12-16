/** Goal domain types matching docs/API.md and docs/DATABASE.md. */

export const GOAL_CATEGORIES = [
  "mathematics",
  "english",
  "japanese",
  "academic",
  "discipline",
] as const;

export type GoalCategory = (typeof GOAL_CATEGORIES)[number];

export const GOAL_PRIORITIES = [1, 2, 3] as const;

export type GoalPriority = (typeof GOAL_PRIORITIES)[number];

export const GOAL_STATUSES = ["active", "completed", "archived"] as const;

export type GoalStatus = (typeof GOAL_STATUSES)[number];

export interface Goal {
  id: string;
  title: string;
  description: string | null;
  category: GoalCategory;
  parent_goal_id: string | null;
  priority: GoalPriority;
  status: GoalStatus;
  target_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface GoalListParams {
  limit?: number;
  offset?: number;
  category?: GoalCategory;
  status?: GoalStatus;
}

export interface CreateGoalInput {
  title: string;
  description: string | null;
  category: GoalCategory;
  parent_goal_id: string | null;
  priority: GoalPriority;
  target_date: string | null;
}

export interface UpdateGoalInput {
  title?: string;
  description?: string | null;
  category?: GoalCategory;
  parent_goal_id?: string | null;
  priority?: GoalPriority;
  status?: GoalStatus;
  target_date?: string | null;
}
