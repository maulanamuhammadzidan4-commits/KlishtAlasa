import type {
  ActivityCategory,
  ActivitySource,
  ClassificationSource,
} from "@/types/activities";

export const ACTIVITY_CATEGORY_LABELS: Record<ActivityCategory, string> = {
  learning: "Learning",
  research: "Research",
  entertainment: "Entertainment",
  communication: "Communication",
  other: "Other",
  unclassified: "Unclassified",
};

export const CLASSIFICATION_SOURCE_LABELS: Record<ClassificationSource, string> =
  {
    rule: "Rule",
    user: "User",
    unknown: "Unknown",
  };

export const ACTIVITY_SOURCE_LABELS: Record<ActivitySource, string> = {
  browser: "Browser",
};
