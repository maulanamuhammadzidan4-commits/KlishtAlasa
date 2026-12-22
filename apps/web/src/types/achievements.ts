/** Achievement domain types matching the finalized M4 Achievements API contract. */

import { GOAL_CATEGORIES, type GoalCategory } from "@/types/goals";

export const ACHIEVEMENT_CATEGORIES = GOAL_CATEGORIES;

export type AchievementCategory = GoalCategory;

export const ACHIEVEMENT_SUMMARY_BUCKETS = [
  "none",
  "day",
  "week",
  "month",
] as const;

export type AchievementSummaryBucket =
  (typeof ACHIEVEMENT_SUMMARY_BUCKETS)[number];

export interface Achievement {
  id: string;
  goal_id: string | null;
  category: AchievementCategory;
  title: string;
  description: string | null;
  quantity: number | null;
  unit: string | null;
  score: number | null;
  score_max: number | null;
  achieved_at: string;
  created_at: string;
  updated_at: string;
}

export interface AchievementListParams {
  category?: AchievementCategory;
  goal_id?: string;
  start_at?: string;
  end_at?: string;
  limit?: number;
  offset?: number;
}

export interface AchievementSummaryParams {
  start_at: string;
  end_at: string;
  category?: AchievementCategory;
  goal_id?: string;
  bucket?: AchievementSummaryBucket;
  timezone?: string;
}

export interface CreateAchievementInput {
  category: AchievementCategory;
  title: string;
  achieved_at: string;
  description?: string | null;
  goal_id?: string | null;
  quantity?: number | null;
  unit?: string | null;
  score?: number | null;
  score_max?: number | null;
}

export interface UpdateAchievementInput {
  category?: AchievementCategory;
  title?: string;
  achieved_at?: string;
  description?: string | null;
  goal_id?: string | null;
  quantity?: number | null;
  unit?: string | null;
  score?: number | null;
  score_max?: number | null;
}

export interface AchievementQuantityTotal {
  unit: string;
  total: number;
  entries: number;
}

export interface AchievementScoreSummary {
  entries: number;
  total_score: number;
  total_score_max: number;
  score_ratio: number;
}

export interface AchievementCategorySummary {
  category: AchievementCategory;
  achievements: number;
  quantities: AchievementQuantityTotal[];
  scores: AchievementScoreSummary | null;
}

export interface AchievementTrendBucket {
  start_date: string;
  achievements: number;
}

export interface AchievementSummaryPeriod {
  start_at: string;
  end_at: string;
}

export interface AchievementSummaryFilters {
  category: AchievementCategory | null;
  goal_id: string | null;
}

export interface AchievementSummary {
  basis: "manual_achievements";
  note: string;
  period: AchievementSummaryPeriod;
  filters: AchievementSummaryFilters;
  timezone: string;
  bucket: AchievementSummaryBucket;
  total_achievements: number;
  by_category: AchievementCategorySummary[];
  buckets: AchievementTrendBucket[] | null;
}
