import { useState, type FormEvent } from "react";

import { ErrorAlert } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  GOAL_CATEGORY_LABELS,
  GOAL_PRIORITY_LABELS,
  GOAL_STATUS_LABELS,
} from "@/features/goals/labels";
import {
  MAX_GOAL_TITLE_LENGTH,
  validateGoalForm,
  wouldCreateParentCycle,
  type GoalFormErrors,
  type GoalFormValues,
} from "@/features/goals/validation";
import {
  GOAL_CATEGORIES,
  GOAL_PRIORITIES,
  GOAL_STATUSES,
  type CreateGoalInput,
  type Goal,
  type UpdateGoalInput,
} from "@/types/goals";

export interface GoalFormProps {
  mode: "create" | "edit";
  initialGoal?: Goal;
  existingGoals: Goal[];
  isSubmitting: boolean;
  submitError: Error | null;
  onCreate: (payload: CreateGoalInput) => Promise<void>;
  onUpdate: (goalId: string, payload: UpdateGoalInput) => Promise<void>;
  onCancel: () => void;
}

function toInitialValues(goal?: Goal): GoalFormValues {
  return {
    title: goal?.title ?? "",
    description: goal?.description ?? "",
    category: goal?.category ?? "mathematics",
    parent_goal_id: goal?.parent_goal_id ?? "",
    priority: String(goal?.priority ?? 2),
    status: goal?.status ?? "active",
    target_date: goal?.target_date ?? "",
  };
}

export function GoalForm({
  mode,
  initialGoal,
  existingGoals,
  isSubmitting,
  submitError,
  onCreate,
  onUpdate,
  onCancel,
}: GoalFormProps) {
  const [values, setValues] = useState<GoalFormValues>(() =>
    toInitialValues(initialGoal),
  );
  const [errors, setErrors] = useState<GoalFormErrors>({});

  const availableParentGoals = existingGoals.filter((candidate) => {
    if (mode === "edit" && initialGoal) {
      return !wouldCreateParentCycle(
        initialGoal.id,
        candidate.id,
        existingGoals,
      );
    }
    return true;
  });

  const missingCurrentParentId =
    values.parent_goal_id &&
    !availableParentGoals.some((goal) => goal.id === values.parent_goal_id)
      ? values.parent_goal_id
      : null;

  function updateField<K extends keyof GoalFormValues>(
    field: K,
    nextValue: GoalFormValues[K],
  ) {
    setValues((prev) => ({ ...prev, [field]: nextValue }));
    setErrors((prev) => {
      if (!prev[field]) {
        return prev;
      }
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const validation = validateGoalForm(values, {
      mode,
      editingGoalId: initialGoal?.id,
      existingGoals,
    });

    if (Object.keys(validation.errors).length > 0) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});

    if (mode === "create" && validation.createPayload) {
      await onCreate(validation.createPayload);
      return;
    }

    if (mode === "edit" && initialGoal && validation.updatePayload) {
      await onUpdate(initialGoal.id, validation.updatePayload);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3" noValidate>
      <ErrorAlert error={submitError} className="px-3 py-2" />

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="goal-title">Title</Label>
          <span className="text-[10px] text-muted-foreground">
            {values.title.trim().length}/{MAX_GOAL_TITLE_LENGTH}
          </span>
        </div>
        <Input
          id="goal-title"
          name="title"
          value={values.title}
          onChange={(e) => updateField("title", e.target.value)}
          placeholder="e.g. Master MEXT calculus fundamentals"
          aria-invalid={Boolean(errors.title)}
          disabled={isSubmitting}
          required
        />
        {errors.title ? (
          <p className="text-[11px] text-destructive">{errors.title}</p>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="goal-category">Category</Label>
          <Select
            id="goal-category"
            name="category"
            value={values.category}
            onChange={(e) => updateField("category", e.target.value)}
            aria-invalid={Boolean(errors.category)}
            disabled={isSubmitting}
          >
            {GOAL_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {GOAL_CATEGORY_LABELS[category]}
              </option>
            ))}
          </Select>
          {errors.category ? (
            <p className="text-[11px] text-destructive">{errors.category}</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="goal-priority">Priority</Label>
          <Select
            id="goal-priority"
            name="priority"
            value={values.priority}
            onChange={(e) => updateField("priority", e.target.value)}
            aria-invalid={Boolean(errors.priority)}
            disabled={isSubmitting}
          >
            {GOAL_PRIORITIES.map((priority) => (
              <option key={priority} value={String(priority)}>
                {GOAL_PRIORITY_LABELS[priority]}
              </option>
            ))}
          </Select>
          {errors.priority ? (
            <p className="text-[11px] text-destructive">{errors.priority}</p>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="goal-target-date">Target Date</Label>
          <Input
            id="goal-target-date"
            name="target_date"
            type="date"
            value={values.target_date}
            onChange={(e) => updateField("target_date", e.target.value)}
            aria-invalid={Boolean(errors.target_date)}
            disabled={isSubmitting}
          />
          {errors.target_date ? (
            <p className="text-[11px] text-destructive">{errors.target_date}</p>
          ) : null}
        </div>

        {mode === "edit" ? (
          <div className="space-y-1.5">
            <Label htmlFor="goal-status">Status</Label>
            <Select
              id="goal-status"
              name="status"
              value={values.status}
              onChange={(e) => updateField("status", e.target.value)}
              aria-invalid={Boolean(errors.status)}
              disabled={isSubmitting}
            >
              {GOAL_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {GOAL_STATUS_LABELS[status]}
                </option>
              ))}
            </Select>
            {errors.status ? (
              <p className="text-[11px] text-destructive">{errors.status}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="goal-parent">Parent Goal (Optional)</Label>
        <Select
          id="goal-parent"
          name="parent_goal_id"
          value={values.parent_goal_id}
          onChange={(e) => updateField("parent_goal_id", e.target.value)}
          aria-invalid={Boolean(errors.parent_goal_id)}
          disabled={isSubmitting}
        >
          <option value="">None (top-level goal)</option>
          {missingCurrentParentId ? (
            <option value={missingCurrentParentId}>
              Current parent ({missingCurrentParentId.slice(0, 8)}…)
            </option>
          ) : null}
          {availableParentGoals.map((goal) => (
            <option key={goal.id} value={goal.id}>
              {goal.title} ({GOAL_CATEGORY_LABELS[goal.category]})
            </option>
          ))}
        </Select>
        {errors.parent_goal_id ? (
          <p className="text-[11px] text-destructive">{errors.parent_goal_id}</p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="goal-description">Description</Label>
          <span className="text-[10px] text-muted-foreground">
            {values.description.trim().length}/2000
          </span>
        </div>
        <Textarea
          id="goal-description"
          name="description"
          value={values.description}
          onChange={(e) => updateField("description", e.target.value)}
          placeholder="Scope, exam topics, or success criteria..."
          aria-invalid={Boolean(errors.description)}
          disabled={isSubmitting}
        />
        {errors.description ? (
          <p className="text-[11px] text-destructive">{errors.description}</p>
        ) : null}
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onCancel}
          disabled={isSubmitting}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={isSubmitting}>
          {isSubmitting
            ? mode === "create"
              ? "Creating..."
              : "Saving..."
            : mode === "create"
              ? "Create Goal"
              : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
