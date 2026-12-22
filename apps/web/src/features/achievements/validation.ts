import {
  ACHIEVEMENT_CATEGORIES,
  type Achievement,
  type AchievementCategory,
  type CreateAchievementInput,
  type UpdateAchievementInput,
} from "@/types/achievements";
import type { Goal } from "@/types/goals";

export const MAX_ACHIEVEMENT_TITLE_LENGTH = 120;
export const MAX_ACHIEVEMENT_DESCRIPTION_LENGTH = 2000;
export const MAX_ACHIEVEMENT_UNIT_LENGTH = 30;
export const MAX_ACHIEVEMENT_NUMBER = 1_000_000_000;
export const MAX_SUMMARY_PERIOD_DAYS = 366;
export const ACHIEVED_AT_MIN_MS = Date.parse("2000-01-01T00:00:00Z");
export const ACHIEVED_AT_FUTURE_SKEW_MS = 5 * 60 * 1000;

export interface AchievementFormValues {
  category: string;
  title: string;
  description: string;
  goal_id: string;
  quantity: string;
  unit: string;
  score: string;
  score_max: string;
  achieved_at: string; // HTML datetime-local value (YYYY-MM-DDTHH:mm)
}

export type AchievementFormField = keyof AchievementFormValues | "form";
export type AchievementFormErrors = Partial<
  Record<AchievementFormField, string>
>;

export interface AchievementValidationOptions {
  mode: "create" | "edit";
  initialAchievement?: Achievement;
  goalsById: Map<string, Goal>;
  nowMs?: number;
}

export interface AchievementValidationResult {
  errors: AchievementFormErrors;
  createPayload?: CreateAchievementInput;
  updatePayload?: UpdateAchievementInput;
}

function isAchievementCategory(value: string): value is AchievementCategory {
  return (ACHIEVEMENT_CATEGORIES as readonly string[]).includes(value);
}

function parseFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return Number.NaN;
  }
  return num;
}

function parseLocalDateTimeToUtcIso(raw: string): {
  iso?: string;
  ms?: number;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {};
  }
  const parsed = new Date(trimmed);
  const ms = parsed.getTime();
  if (Number.isNaN(ms)) {
    return {};
  }
  return { iso: parsed.toISOString(), ms };
}

export function isSummaryPeriodTooLong(
  startIso: string | undefined,
  endIso: string | undefined,
): boolean {
  if (!startIso || !endIso) {
    return false;
  }
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return false;
  }
  return endMs - startMs > MAX_SUMMARY_PERIOD_DAYS * 24 * 60 * 60 * 1000;
}

function normalizeIsoToMinutes(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  date.setSeconds(0, 0);
  return date.toISOString();
}

export function validateAchievementForm(
  values: AchievementFormValues,
  options: AchievementValidationOptions,
): AchievementValidationResult {
  const errors: AchievementFormErrors = {};
  const nowMs = options.nowMs ?? Date.now();
  const initial = options.initialAchievement;

  // category
  if (!isAchievementCategory(values.category)) {
    errors.category = "Select a valid category.";
  }

  // title
  const trimmedTitle = values.title.trim();
  if (!trimmedTitle) {
    errors.title = "Title is required.";
  } else if (trimmedTitle.length > MAX_ACHIEVEMENT_TITLE_LENGTH) {
    errors.title = `Title must be ${MAX_ACHIEVEMENT_TITLE_LENGTH} characters or fewer.`;
  }

  // description
  const trimmedDescription = values.description.trim();
  if (trimmedDescription.length > MAX_ACHIEVEMENT_DESCRIPTION_LENGTH) {
    errors.description = `Description must be ${MAX_ACHIEVEMENT_DESCRIPTION_LENGTH.toLocaleString()} characters or fewer.`;
  }
  const normalizedDescription = trimmedDescription || null;

  // goal_id
  const trimmedGoalId = values.goal_id.trim();
  const normalizedGoalId = trimmedGoalId || null;
  const isGoalChanged =
    options.mode === "create" ||
    normalizedGoalId !== (initial?.goal_id ?? null);
  if (normalizedGoalId && isGoalChanged) {
    const goal = options.goalsById.get(normalizedGoalId);
    if (goal && goal.status === "archived") {
      errors.goal_id = "Archived goals cannot be linked to an achievement.";
    }
  }

  // quantity + unit (all-or-nothing)
  const quantityRaw = values.quantity.trim();
  const unitRaw = values.unit.trim();
  let normalizedQuantity: number | null = null;
  let normalizedUnit: string | null = null;

  if (Boolean(quantityRaw) !== Boolean(unitRaw)) {
    if (!quantityRaw) {
      errors.quantity = "Quantity is required when a unit is set.";
    }
    if (!unitRaw) {
      errors.unit = "Unit is required when a quantity is set.";
    }
  } else if (quantityRaw && unitRaw) {
    const parsedQty = parseFiniteNumber(quantityRaw);
    if (parsedQty === null || Number.isNaN(parsedQty)) {
      errors.quantity = "Enter a valid finite number.";
    } else if (parsedQty <= 0) {
      errors.quantity = "Quantity must be greater than 0.";
    } else if (parsedQty > MAX_ACHIEVEMENT_NUMBER) {
      errors.quantity = `Quantity must be at most ${MAX_ACHIEVEMENT_NUMBER.toLocaleString()}.`;
    } else {
      normalizedQuantity = parsedQty;
    }

    if (unitRaw.length > MAX_ACHIEVEMENT_UNIT_LENGTH) {
      errors.unit = `Unit must be ${MAX_ACHIEVEMENT_UNIT_LENGTH} characters or fewer.`;
    } else {
      normalizedUnit = unitRaw;
    }
  }

  // score + score_max (all-or-nothing)
  const scoreRaw = values.score.trim();
  const scoreMaxRaw = values.score_max.trim();
  let normalizedScore: number | null = null;
  let normalizedScoreMax: number | null = null;

  if (Boolean(scoreRaw) !== Boolean(scoreMaxRaw)) {
    if (!scoreRaw) {
      errors.score = "Score is required when max score is set.";
    }
    if (!scoreMaxRaw) {
      errors.score_max = "Max score is required when score is set.";
    }
  } else if (scoreRaw && scoreMaxRaw) {
    const parsedScore = parseFiniteNumber(scoreRaw);
    const parsedScoreMax = parseFiniteNumber(scoreMaxRaw);

    if (parsedScoreMax === null || Number.isNaN(parsedScoreMax)) {
      errors.score_max = "Enter a valid finite number.";
    } else if (parsedScoreMax <= 0) {
      errors.score_max = "Max score must be greater than 0.";
    } else if (parsedScoreMax > MAX_ACHIEVEMENT_NUMBER) {
      errors.score_max = `Max score must be at most ${MAX_ACHIEVEMENT_NUMBER.toLocaleString()}.`;
    } else {
      normalizedScoreMax = parsedScoreMax;
    }

    if (parsedScore === null || Number.isNaN(parsedScore)) {
      errors.score = "Enter a valid finite number.";
    } else if (parsedScore < 0) {
      errors.score = "Score must be 0 or greater.";
    } else if (parsedScore > MAX_ACHIEVEMENT_NUMBER) {
      errors.score = `Score must be at most ${MAX_ACHIEVEMENT_NUMBER.toLocaleString()}.`;
    } else if (
      normalizedScoreMax !== null &&
      parsedScore > normalizedScoreMax
    ) {
      errors.score = "Score cannot exceed max score.";
    } else {
      normalizedScore = parsedScore;
    }
  }

  // achieved_at (re-checked on edit only when modified)
  const parsedAchieved = parseLocalDateTimeToUtcIso(values.achieved_at);
  const initialAchievedNormalized = initial
    ? normalizeIsoToMinutes(initial.achieved_at)
    : null;
  const isAchievedChanged =
    options.mode === "create" ||
    (parsedAchieved.iso !== undefined &&
      normalizeIsoToMinutes(parsedAchieved.iso) !== initialAchievedNormalized);

  if (!values.achieved_at.trim()) {
    errors.achieved_at = "Achieved date and time is required.";
  } else if (!parsedAchieved.iso || parsedAchieved.ms === undefined) {
    errors.achieved_at = "Enter a valid date and time.";
  } else if (isAchievedChanged) {
    if (parsedAchieved.ms < ACHIEVED_AT_MIN_MS) {
      errors.achieved_at = "Date must be on or after January 1, 2000 (UTC).";
    } else if (parsedAchieved.ms > nowMs + ACHIEVED_AT_FUTURE_SKEW_MS) {
      errors.achieved_at =
        "Date cannot be more than 5 minutes in the future.";
    }
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }

  const category = values.category as AchievementCategory;
  const achievedAtIso = parsedAchieved.iso as string;

  if (options.mode === "create") {
    const createPayload: CreateAchievementInput = {
      category,
      title: trimmedTitle,
      achieved_at: achievedAtIso,
      description: normalizedDescription,
      goal_id: normalizedGoalId,
      quantity: normalizedQuantity,
      unit: normalizedUnit,
      score: normalizedScore,
      score_max: normalizedScoreMax,
    };
    return { errors, createPayload };
  }

  // Build minimal PATCH payload so unchanged fields (especially archived goal_id
  // and achieved_at) are omitted per contract rules.
  const updatePayload: UpdateAchievementInput = {};
  if (initial) {
    if (category !== initial.category) {
      updatePayload.category = category;
    }
    if (trimmedTitle !== initial.title) {
      updatePayload.title = trimmedTitle;
    }
    if (normalizedDescription !== initial.description) {
      updatePayload.description = normalizedDescription;
    }
    if (normalizedGoalId !== initial.goal_id) {
      updatePayload.goal_id = normalizedGoalId;
    }
    if (isAchievedChanged) {
      updatePayload.achieved_at = achievedAtIso;
    }

    const quantityChanged =
      normalizedQuantity !== initial.quantity || normalizedUnit !== initial.unit;
    if (quantityChanged) {
      if (normalizedQuantity === null && normalizedUnit === null) {
        updatePayload.quantity = null;
        updatePayload.unit = null;
      } else {
        if (normalizedQuantity !== initial.quantity) {
          updatePayload.quantity = normalizedQuantity;
        }
        if (normalizedUnit !== initial.unit) {
          updatePayload.unit = normalizedUnit;
        }
      }
    }

    const scoreChanged =
      normalizedScore !== initial.score ||
      normalizedScoreMax !== initial.score_max;
    if (scoreChanged) {
      if (normalizedScore === null && normalizedScoreMax === null) {
        updatePayload.score = null;
        updatePayload.score_max = null;
      } else {
        if (normalizedScore !== initial.score) {
          updatePayload.score = normalizedScore;
        }
        if (normalizedScoreMax !== initial.score_max) {
          updatePayload.score_max = normalizedScoreMax;
        }
      }
    }
  }

  if (Object.keys(updatePayload).length === 0) {
    errors.form = "Make at least one change before saving.";
    return { errors };
  }

  return { errors, updatePayload };
}
