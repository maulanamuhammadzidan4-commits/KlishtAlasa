import { type FormEvent, type KeyboardEvent, useState } from "react";
import { AlertCircle, AlertTriangle, Loader2, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { MAX_MESSAGE_CONTENT_LENGTH } from "@/features/chat/api";
import { describeChatError } from "@/features/chat/errors";
import { ACTIVITY_CONTEXT_OPTIONS } from "@/features/chat/utils";
import { ApiClientError } from "@/lib/api-client";
import { cn } from "@/lib/utils";

export interface ChatComposerProps {
  disabled?: boolean;
  isSending: boolean;
  sendError: Error | null;
  activityDays: number | null;
  onActivityDaysChange: (days: number | null) => void;
  onSend: (content: string) => Promise<boolean>;
  onDismissError: () => void;
}

export function ChatComposer({
  disabled = false,
  isSending,
  sendError,
  activityDays,
  onActivityDaysChange,
  onSend,
  onDismissError,
}: ChatComposerProps) {
  const [draft, setDraft] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const trimmed = draft.trim();
  const charCount = draft.length;
  const isOverLimit = trimmed.length > MAX_MESSAGE_CONTENT_LENGTH;
  const describedError = sendError ? describeChatError(sendError) : null;
  const errorDetails =
    sendError instanceof ApiClientError && sendError.details?.length
      ? sendError.details
      : undefined;

  async function submitDraft() {
    if (disabled || isSending) {
      return;
    }

    if (!trimmed) {
      setValidationError("Enter a message before sending.");
      return;
    }

    if (trimmed.length > MAX_MESSAGE_CONTENT_LENGTH) {
      setValidationError(
        `Messages must be ${MAX_MESSAGE_CONTENT_LENGTH.toLocaleString()} characters or fewer.`,
      );
      return;
    }

    setValidationError(null);
    const succeeded = await onSend(trimmed);
    if (succeeded) {
      setDraft("");
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitDraft();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void submitDraft();
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-2 border-t bg-muted/20 p-3"
      aria-label="Send message"
    >
      {describedError ? (
        <div
          role="alert"
          className={cn(
            "flex flex-col items-start gap-2 rounded-md border p-2.5 text-xs",
            describedError.tone === "warning"
              ? "border-amber-500/35 bg-amber-500/10 text-foreground"
              : "border-danger-border bg-danger-surface text-danger-foreground",
          )}
        >
          <div className="flex w-full items-start gap-2">
            {describedError.tone === "warning" ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-medium">{describedError.title}</p>
              <p className="mt-0.5 text-[11px]">{describedError.message}</p>
              {describedError.hint ? (
                <p
                  className={cn(
                    "mt-1 text-[11px]",
                    describedError.tone === "warning"
                      ? "text-muted-foreground"
                      : "opacity-90",
                  )}
                >
                  {describedError.hint}
                </p>
              ) : null}
              {errorDetails ? (
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
                  {errorDetails.map((detail, index) => (
                    <li key={`${detail.field}-${index}`}>
                      {detail.field}: {detail.issue}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {describedError.retryable && trimmed ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSending || disabled}
                onClick={() => void submitDraft()}
              >
                Retry
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onDismissError}
            >
              Dismiss
            </Button>
          </div>
        </div>
      ) : null}

      {validationError ? (
        <p role="alert" className="text-[11px] text-danger-foreground">
          {validationError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Label
            htmlFor="chat-activity-context"
            className="text-[11px] font-medium text-muted-foreground"
          >
            Activity context
          </Label>
          <Select
            id="chat-activity-context"
            aria-describedby="chat-activity-context-note"
            value={activityDays === null ? "" : String(activityDays)}
            disabled={disabled || isSending}
            onChange={(event) => {
              const raw = event.target.value;
              onActivityDaysChange(raw === "" ? null : Number(raw));
            }}
            className="h-7 w-32 text-[11px]"
          >
            {ACTIVITY_CONTEXT_OPTIONS.map((option) => (
              <option key={option.value || "off"} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>

        <p
          id="chat-activity-context-note"
          className="text-[10px] text-muted-foreground"
        >
          {activityDays === null
            ? "Activity summary is not sent to the AI provider."
            : `Sends aggregated ${activityDays}-day summary (categories & top domains only; no raw events, URLs, or titles).`}
        </p>
      </div>

      <Textarea
        aria-label="Message"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          if (validationError) {
            setValidationError(null);
          }
        }}
        onKeyDown={handleKeyDown}
        placeholder="Ask the AI Supervisor about your study goals, plans, or schedule…"
        disabled={disabled || isSending}
        rows={3}
        className="min-h-[72px] resize-y bg-background"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] text-muted-foreground">
          Enter to send · Shift+Enter for newline · Active goals included by
          default
        </p>

        <div className="flex items-center gap-2">
          <span
            className={cn(
              "font-mono text-[10px]",
              isOverLimit ? "text-danger-foreground" : "text-muted-foreground",
            )}
          >
            {charCount.toLocaleString()} /{" "}
            {MAX_MESSAGE_CONTENT_LENGTH.toLocaleString()}
          </span>
          <Button
            type="submit"
            size="sm"
            disabled={disabled || isSending || !trimmed || isOverLimit}
          >
            {isSending ? (
              <>
                <Loader2 className="animate-spin" />
                Sending…
              </>
            ) : (
              <>
                <Send />
                Send
              </>
            )}
          </Button>
        </div>
      </div>
    </form>
  );
}
