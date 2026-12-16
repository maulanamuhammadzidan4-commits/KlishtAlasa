import {
  GOAL_CATEGORIES,
  GOAL_PRIORITIES,
  GOAL_STATUSES,
  type CreateGoalInput,
  type Goal,
  type GoalCategory,
  type GoalPriority,
  type GoalStatus,
  type UpdateGoalInput,
} from "@/types/goals";

export interface GoalFormValues {
  title: string;
  description: string;
  category: string;
  parent_goal_id: string;
  priority: string;
  status: string;
  target_date: string;
}

export type GoalFormField = keyof GoalFormValues;

export type GoalFormErrors = Partial<Record<GoalFormField, string>>;

export const MAX_GOAL_TITLE_LENGTH = 120;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidCalendarDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

/** Returns true if setting `candidateParentId` on `goalId` creates a parent cycle. */
export function wouldCreateParentCycle(
  goalId: string,
  candidateParentId: string,
  goals: Goal[],
): boolean {
  if (candidateParentId === goalId) {
    return true;
  }
  const byId = new Map(goals.map((goal) => [goal.id, goal]));
  const visited = new Set<string>([goalId]);
  let currentId: string | null = candidateParentId;

  while (currentId) {
    if (visited.has(currentId)) {
      return true;
    }
    visited.add(currentId);
    currentId = byId.get(currentId)?.parent_goal_id ?? null;
  }

  return false;
}

export function validateGoalForm(
  values: GoalFormValues,
  options: {
    mode: "create" | "edit";
    editingGoalId?: string;
    existingGoals?: Goal[];
  },
): {
  errors: GoalFormErrors;
  createPayload?: CreateGoalInput;
  updatePayload?: UpdateGoalInput;
} {
  const errors: GoalFormErrors = {};

  const trimmedTitle = values.title.trim();
  if (!trimmedTitle) {
    errors.title = "Title is required.";
  } else if (trimmedTitle.length > MAX_GOAL_TITLE_LENGTH) {
    errors.title = `Title must be ${MAX_GOAL_TITLE_LENGTH} characters or fewer.`;
  }

  const trimmedDescription = values.description.trim();
  if (trimmedDescription.length > 2000) {
    errors.description = "Description must be 2000 characters or fewer.";
  }

  if (!GOAL_CATEGORIES.includes(values.category as GoalCategory)) {
    errors.category = "Select a valid category.";
  }

  const parsedPriority = Number(values.priority);
  if (
    !Number.isInteger(parsedPriority) ||
    !GOAL_PRIORITIES.includes(parsedPriority as GoalPriority)
  ) {
    errors.priority = "Priority must be 1, 2, or 3.";
  }

  if (
    options.mode === "edit" &&
    !GOAL_STATUSES.includes(values.status as GoalStatus)
  ) {
    errors.status = "Select a valid status.";
  }

  const trimmedParentId = values.parent_goal_id.trim();
  if (trimmedParentId) {
    if (!UUID_PATTERN.test(trimmedParentId)) {
      errors.parent_goal_id = "Parent goal must be a valid UUID.";
    } else if (
      options.mode === "edit" &&
      options.editingGoalId &&
      wouldCreateParentCycle(
        options.editingGoalId,
        trimmedParentId,
        options.existingGoals ?? [],
      )
    ) {
      errors.parent_goal_id = "Selected parent goal would create a cycle.";
    }
  }

  const trimmedTargetDate = values.target_date.trim();
  if (trimmedTargetDate && !isValidCalendarDate(trimmedTargetDate)) {
    errors.target_date = "Target date must be a valid YYYY-MM-DD date.";
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }

  const basePayload = {
    title: trimmedTitle,
    description: trimmedDescription || null,
    category: values.category as GoalCategory,
    parent_goal_id: trimmedParentId || null,
    priority: parsedPriority as GoalPriority,
    target_date: trimmedTargetDate || null,
  };

  if (options.mode === "create") {
    return {
      errors,
      createPayload: basePayload,
    };
  }

  return {
    errors,
    updatePayload: {
      ...basePayload,
      status: values.status as GoalStatus,
    },
  };
}
