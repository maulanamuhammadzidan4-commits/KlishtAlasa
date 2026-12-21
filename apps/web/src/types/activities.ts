/** Activity Monitor domain types matching services/api/app/schemas/activity.py. */

export const ACTIVITY_CATEGORIES = [
  "learning",
  "research",
  "entertainment",
  "communication",
  "other",
  "unclassified",
] as const;

export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number];

/**
 * rule      deterministic backend rule
 * unknown   no rule matched
 * override  persistent domain-level manual classification (applies to the whole domain)
 * user      legacy: a manual correction of ONE event made before domain overrides existed
 */
export const CLASSIFICATION_SOURCES = [
  "rule",
  "user",
  "unknown",
  "override",
] as const;

export type ClassificationSource = (typeof CLASSIFICATION_SOURCES)[number];

export const ACTIVITY_SOURCES = ["browser"] as const;

export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];

export interface ActivityRecord {
  id: string;
  event_id: string;
  source: ActivitySource;
  browser: string;
  domain: string;
  started_at: string;
  ended_at: string;
  duration_seconds: number;
  category: ActivityCategory;
  classification_source: ClassificationSource;
  created_at: string;
}

export interface ActivityListParams {
  start_at?: string;
  end_at?: string;
  category?: ActivityCategory;
  domain?: string;
  limit?: number;
  offset?: number;
}

export interface ActivitySummaryParams {
  start_at: string;
  end_at: string;
  domain_limit?: number;
}

export interface ActivityCategoryTotal {
  category: ActivityCategory;
  duration_seconds: number;
  event_count: number;
}

export interface ActivityDomainTotal {
  domain: string;
  duration_seconds: number;
  event_count: number;
}

export interface ActivitySummaryPeriod {
  start_at: string;
  end_at: string;
}

export interface ActivitySummary {
  period: ActivitySummaryPeriod;
  total_observed_duration_seconds: number;
  event_count: number;
  by_category: ActivityCategoryTotal[];
  by_domain: ActivityDomainTotal[];
  domain_count: number;
}

export interface UpdateActivityClassificationInput {
  category: ActivityCategory;
}

/** Response of DELETE /domain-classification-overrides/{domain}. */
export interface DomainOverrideRemoved {
  domain: string;
  /** Stored activities that fell back to the rule result / unclassified. */
  affected_activities: number;
}
