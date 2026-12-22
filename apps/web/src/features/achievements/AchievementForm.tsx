import { useState, type FormEvent } from "react";

import { ErrorAlert } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ACHIEVEMENT_CATEGORY_LABELS,
  toLocalDateTimeInputValue,
} from "@/features/achievements/labels";
import {
  MAX_ACHIEVEMENT_DESCRIPTION_LENGTH,
  MAX_ACHIEVEMENT_TITLE_LENGTH,
  MAX_ACHIEVEMENT_UNIT_LENGTH,
  validateAchievementForm,
  type AchievementFormErrors,
  type AchievementFormValues,
} from "@/features/achievements/validation";
import {
  ACHIEVEMENT_CATEGORIES,
  type Achievement,
  type CreateAchievementInput,
  type UpdateAchievementInput,
} from "@/types/achievements";
import type { Goal } from "@/types/goals";

export interface AchievementFormProps {
  mode: "create" | "edit";
  initialAchievement?: Achievement;
  goals: Goal[];
  goalsById: Map<string, Goal>;
  isSubmitting: boolean;
  submitError: Error | null;
  onCreate: (payload: CreateAchievementInput) => Promise<void>;
  onUpdate: (
    achievementId: string,
    payload: UpdateAchievementInput,
  ) => Promise<void>;
  onCancel: () => void;
}

function toInitialValues(achievement?: Achievement): AchievementFormValues {
  const achievedDate = achievement
    ? new Date(achievement.achieved_at)
    : new Date();
  const achievedInput = Number.isNaN(achievedDate.getTime())
    ? ""
    : toLocalDateTimeInputValue(achievedDate);

  return {
    category: achievement?.category ?? "mathematics",
    title: achievement?.title ?? "",
    description: achievement?.description ?? "",
    goal_id: achievement?.goal_id ?? "",
    quantity:
      achievement?.quantity !== null && achievement?.quantity !== undefined
        ? String(achievement.quantity)
        : "",
    unit: achievement?.unit ?? "",
    score:
      achievement?.score !== null && achievement?.score !== undefined
        ? String(achievement.score)
        : "",
    score_max:
      achievement?.score_max !== null && achievement?.score_max !== undefined
        ? String(achievement.score_max)
        : "",
    achieved_at: achievedInput,
  };
}

export function AchievementForm({
  mode,
  initialAchievement,
  goals,
  goalsById,
  isSubmitting,
  submitError,
  onCreate,
  onUpdate,
  onCancel,
}: AchievementFormProps) {
  const [values, setValues] = useState<AchievementFormValues>(() =>
    toInitialValues(initialAchievement),
  );
  const [errors, setErrors] = useState<AchievementFormErrors>({});

  // Only non-archived goals are allowed when creating or changing a link.
  // An existing link to a goal that was archived later is preserved cleanly.
  const selectableGoals = goals.filter((goal) => goal.status !== "archived");
  const currentGoalId = initialAchievement?.goal_id ?? null;
  const currentGoal = currentGoalId ? goalsById.get(currentGoalId) : undefined;
  const preserveExistingGoalOption =
    mode === "edit" &&
    currentGoalId &&
    !selectableGoals.some((goal) => goal.id === currentGoalId);

  function updateField<K extends keyof AchievementFormValues>(
    field: K,
    nextValue: AchievementFormValues[K],
  ) {
    setValues((prev) => ({ ...prev, [field]: nextValue }));
    setErrors((prev) => {
      if (!prev[field] && !prev.form) {
        return prev;
      }
      const next = { ...prev };
      delete next[field];
      delete next.form;
      return next;
    });
  }

  function clearPair(fields: ["quantity", "unit"] | ["score", "score_max"]) {
    setValues((prev) => ({ ...prev, [fields[0]]: "", [fields[1]]: "" }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next[fields[0]];
      delete next[fields[1]];
      delete next.form;
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const validation = validateAchievementForm(values, {
      mode,
      initialAchievement,
      goalsById,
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

    if (mode === "edit" && initialAchievement && validation.updatePayload) {
      await onUpdate(initialAchievement.id, validation.updatePayload);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3" noValidate>
      <ErrorAlert error={submitError} className="px-3 py-2" />

      {errors.form ? (
        <p role="alert" className="text-[11px] text-danger-foreground">
          {errors.form}
        </p>
      ) : null}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="achievement-title">Title</Label>
          <span className="text-[10px] text-muted-foreground">
            {values.title.trim().length}/{MAX_ACHIEVEMENT_TITLE_LENGTH}
          </span>
        </div>
        <Input
          id="achievement-title"
          name="title"
          value={values.title}
          onChange={(event) => updateField("title", event.target.value)}
          placeholder="e.g. Completed quadratic equations practice"
          aria-invalid={Boolean(errors.title)}
          disabled={isSubmitting}
          required
        />
        {errors.title ? (
          <p className="text-[11px] text-danger-foreground">{errors.title}</p>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="achievement-category">Category</Label>
          <Select
            id="achievement-category"
            name="category"
            value={values.category}
            onChange={(event) => updateField("category", event.target.value)}
            aria-invalid={Boolean(errors.category)}
            disabled={isSubmitting}
          >
            {ACHIEVEMENT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {ACHIEVEMENT_CATEGORY_LABELS[category]}
              </option>
            ))}
          </Select>
          {errors.category ? (
            <p className="text-[11px] text-danger-foreground">
              {errors.category}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="achievement-achieved-at">Achieved At</Label>
          <Input
            id="achievement-achieved-at"
            name="achieved_at"
            type="datetime-local"
            value={values.achieved_at}
            onChange={(event) => updateField("achieved_at", event.target.value)}
            aria-invalid={Boolean(errors.achieved_at)}
            disabled={isSubmitting}
            required
          />
          {errors.achieved_at ? (
            <p className="text-[11px] text-danger-foreground">
              {errors.achieved_at}
            </p>
          ) : null}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="achievement-goal">Linked Goal (Optional)</Label>
        <Select
          id="achievement-goal"
          name="goal_id"
          value={values.goal_id}
          onChange={(event) => updateField("goal_id", event.target.value)}
          aria-invalid={Boolean(errors.goal_id)}
          disabled={isSubmitting}
        >
          <option value="">None (standalone achievement)</option>
          {preserveExistingGoalOption && currentGoalId ? (
            <option value={currentGoalId}>
              {currentGoal
                ? `${currentGoal.title} (${currentGoal.status === "archived" ? "Archived — existing link" : "Existing link"})`
                : `Current goal (${currentGoalId.slice(0, 8)}…)`}
            </option>
          ) : null}
          {selectableGoals.map((goal) => (
            <option key={goal.id} value={goal.id}>
              {goal.title}
              {goal.status === "completed" ? " (Completed)" : ""}
            </option>
          ))}
        </Select>
        <p className="text-[10px] text-muted-foreground">
          Category is independent of the linked goal. Archived goals cannot be
          newly selected.
        </p>
        {errors.goal_id ? (
          <p className="text-[11px] text-danger-foreground">{errors.goal_id}</p>
        ) : null}
      </div>

      <fieldset className="space-y-2 rounded-md border bg-muted/20 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <legend className="px-1 text-[11px] font-medium text-foreground">
            Quantity (Optional pair)
          </legend>
          {values.quantity || values.unit ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[10px]"
              disabled={isSubmitting}
              onClick={() => clearPair(["quantity", "unit"])}
            >
              Clear quantity
            </Button>
          ) : null}
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="achievement-quantity" className="text-[11px]">
              Quantity
            </Label>
            <Input
              id="achievement-quantity"
              name="quantity"
              type="number"
              step="any"
              value={values.quantity}
              onChange={(event) => updateField("quantity", event.target.value)}
              placeholder="e.g. 20"
              aria-invalid={Boolean(errors.quantity)}
              disabled={isSubmitting}
            />
            {errors.quantity ? (
              <p className="text-[11px] text-danger-foreground">
                {errors.quantity}
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <Label htmlFor="achievement-unit" className="text-[11px]">
                Unit
              </Label>
              <span className="text-[10px] text-muted-foreground">
                {values.unit.trim().length}/{MAX_ACHIEVEMENT_UNIT_LENGTH}
              </span>
            </div>
            <Input
              id="achievement-unit"
              name="unit"
              value={values.unit}
              onChange={(event) => updateField("unit", event.target.value)}
              placeholder="e.g. questions"
              aria-invalid={Boolean(errors.unit)}
              disabled={isSubmitting}
            />
            {errors.unit ? (
              <p className="text-[11px] text-danger-foreground">
                {errors.unit}
              </p>
            ) : null}
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-2 rounded-md border bg-muted/20 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <legend className="px-1 text-[11px] font-medium text-foreground">
            Score (Optional pair)
          </legend>
          {values.score || values.score_max ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[10px]"
              disabled={isSubmitting}
              onClick={() => clearPair(["score", "score_max"])}
            >
              Clear score
            </Button>
          ) : null}
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="achievement-score" className="text-[11px]">
              Score
            </Label>
            <Input
              id="achievement-score"
              name="score"
              type="number"
              step="any"
              value={values.score}
              onChange={(event) => updateField("score", event.target.value)}
              placeholder="e.g. 16"
              aria-invalid={Boolean(errors.score)}
              disabled={isSubmitting}
            />
            {errors.score ? (
              <p className="text-[11px] text-danger-foreground">
                {errors.score}
              </p>
            ) : null}
          </div>

          <div className="space-y-1">
            <Label htmlFor="achievement-score-max" className="text-[11px]">
              Max Score
            </Label>
            <Input
              id="achievement-score-max"
              name="score_max"
              type="number"
              step="any"
              value={values.score_max}
              onChange={(event) => updateField("score_max", event.target.value)}
              placeholder="e.g. 20"
              aria-invalid={Boolean(errors.score_max)}
              disabled={isSubmitting}
            />
            {errors.score_max ? (
              <p className="text-[11px] text-danger-foreground">
                {errors.score_max}
              </p>
            ) : null}
          </div>
        </div>
      </fieldset>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="achievement-description">Description</Label>
          <span className="text-[10px] text-muted-foreground">
            {values.description.trim().length}/
            {MAX_ACHIEVEMENT_DESCRIPTION_LENGTH}
          </span>
        </div>
        <Textarea
          id="achievement-description"
          name="description"
          value={values.description}
          onChange={(event) => updateField("description", event.target.value)}
          placeholder="Notes about what was completed..."
          aria-invalid={Boolean(errors.description)}
          disabled={isSubmitting}
        />
        {errors.description ? (
          <p className="text-[11px] text-danger-foreground">
            {errors.description}
          </p>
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
              ? "Recording..."
              : "Saving..."
            : mode === "create"
              ? "Record Achievement"
              : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
