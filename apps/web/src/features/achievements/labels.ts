import { GOAL_CATEGORY_LABELS } from "@/features/goals/labels";
import type {
  AchievementCategory,
  AchievementSummaryBucket,
} from "@/types/achievements";

export const ACHIEVEMENT_CATEGORY_LABELS: Record<AchievementCategory, string> =
  GOAL_CATEGORY_LABELS;

export const ACHIEVEMENT_BUCKET_LABELS: Record<
  AchievementSummaryBucket,
  string
> = {
  none: "No trend",
  day: "Daily",
  week: "Weekly (Mon)",
  month: "Monthly",
};

export function getBrowserTimeZone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return resolved && resolved.trim() ? resolved : "UTC";
  } catch {
    return "UTC";
  }
}

export function formatNumberCompact(value: number): string {
  if (Number.isInteger(value)) {
    return value.toLocaleString();
  }
  return value.toLocaleString(undefined, { maximumFractionDigits: 6 });
}

export function formatScoreRatio(ratio: number): string {
  const safe = Math.max(0, Math.min(1, ratio));
  return `${Number((safe * 100).toFixed(1))}%`;
}

export function formatAchievementTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatBucketLabel(
  startDate: string,
  bucket: AchievementSummaryBucket,
): string {
  if (bucket === "month") {
    const [yearStr, monthStr] = startDate.split("-");
    const year = Number(yearStr);
    const month = Number(monthStr);
    if (Number.isFinite(year) && Number.isFinite(month)) {
      const date = new Date(Date.UTC(year, month - 1, 1));
      return new Intl.DateTimeFormat(undefined, {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(date);
    }
  }
  return startDate;
}
