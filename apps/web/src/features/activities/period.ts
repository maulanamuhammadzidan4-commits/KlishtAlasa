export type PeriodPreset = "today" | "last_7_days" | "last_30_days" | "custom";

export interface LocalDateRange {
  startDate: string; // YYYY-MM-DD in local time
  endDate: string; // YYYY-MM-DD in local time (inclusive calendar date)
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function toLocalDateInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function getPresetLocalDateRange(
  preset: Exclude<PeriodPreset, "custom">,
  now: Date = new Date(),
): LocalDateRange {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(end);

  if (preset === "last_7_days") {
    start.setDate(start.getDate() - 6);
  } else if (preset === "last_30_days") {
    start.setDate(start.getDate() - 29);
  }

  return {
    startDate: toLocalDateInputValue(start),
    endDate: toLocalDateInputValue(end),
  };
}

function parseLocalDate(value: string): { year: number; month: number; day: number } | null {
  if (!DATE_PATTERN.test(value)) {
    return null;
  }
  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/**
 * Converts inclusive local calendar dates (`startDate` .. `endDate`) to
 * half-open `[start_at, end_at)` timezone-aware ISO-8601 UTC strings.
 */
export function toUtcIsoPeriod(range: LocalDateRange): {
  start_at?: string;
  end_at?: string;
  error?: string;
} {
  const parsedStart = parseLocalDate(range.startDate);
  const parsedEnd = parseLocalDate(range.endDate);

  if (!parsedStart || !parsedEnd) {
    return { error: "Select valid start and end dates." };
  }

  const localStart = new Date(
    parsedStart.year,
    parsedStart.month - 1,
    parsedStart.day,
    0,
    0,
    0,
    0,
  );
  // Half-open upper bound: local midnight of the day after endDate.
  const localEndExclusive = new Date(
    parsedEnd.year,
    parsedEnd.month - 1,
    parsedEnd.day + 1,
    0,
    0,
    0,
    0,
  );

  if (localEndExclusive.getTime() <= localStart.getTime()) {
    return { error: "End date must be on or after start date." };
  }

  return {
    start_at: localStart.toISOString(),
    end_at: localEndExclusive.toISOString(),
  };
}

export function formatObservedDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  return `${seconds}s`;
}

export function formatLocalTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function formatLocalTimeOnly(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}
