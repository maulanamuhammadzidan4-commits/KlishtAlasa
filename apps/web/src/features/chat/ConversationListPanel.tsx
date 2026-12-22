import { type FormEvent, useState } from "react";
import { Loader2, MessageSquare, Plus } from "lucide-react";

import {
  EmptyPanelState,
  ErrorAlert,
  PaginationControls,
} from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_CONVERSATION_TITLE_LENGTH } from "@/features/chat/api";
import {
  formatChatTimestamp,
  getConversationDisplayTitle,
} from "@/features/chat/format";
import { cn } from "@/lib/utils";
import type { Conversation, CreateConversationInput } from "@/types/chat";

export interface ConversationListPanelProps {
  conversations: Conversation[];
  total: number;
  limit: number;
  offset: number;
  selectedConversationId: string | null;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: Error | null;
  isCreating: boolean;
  createError: Error | null;
  showCreateForm: boolean;
  onToggleCreateForm: (open: boolean) => void;
  onCreateConversation: (payload: CreateConversationInput) => Promise<boolean>;
  onSelectConversation: (conversationId: string) => void;
  onOffsetChange: (nextOffset: number) => void;
  onRetry: () => void;
}

export function ConversationListPanel({
  conversations,
  total,
  limit,
  offset,
  selectedConversationId,
  isLoading,
  isFetching,
  isError,
  error,
  isCreating,
  createError,
  showCreateForm,
  onToggleCreateForm,
  onCreateConversation,
  onSelectConversation,
  onOffsetChange,
  onRetry,
}: ConversationListPanelProps) {
  const [titleDraft, setTitleDraft] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = titleDraft.trim();
    if (trimmed.length > MAX_CONVERSATION_TITLE_LENGTH) {
      setValidationError(
        `Title must be ${MAX_CONVERSATION_TITLE_LENGTH} characters or fewer.`,
      );
      return;
    }

    setValidationError(null);
    const created = await onCreateConversation(
      trimmed ? { title: trimmed } : {},
    );
    if (created) {
      setTitleDraft("");
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {showCreateForm ? (
        <form
          onSubmit={handleSubmit}
          className="space-y-2 rounded-md border bg-muted/20 p-2.5"
          aria-label="New conversation"
        >
          <div className="space-y-1">
            <Label htmlFor="new-conversation-title" className="text-[11px]">
              Conversation title (optional)
            </Label>
            <Input
              id="new-conversation-title"
              value={titleDraft}
              maxLength={MAX_CONVERSATION_TITLE_LENGTH}
              onChange={(event) => {
                setTitleDraft(event.target.value);
                if (validationError) {
                  setValidationError(null);
                }
              }}
              placeholder="e.g. Week 3 study plan"
              disabled={isCreating}
              autoFocus
            />
            <p className="text-[10px] text-muted-foreground">
              Leave blank to title automatically from your first message.
            </p>
          </div>

          {validationError ? (
            <p role="alert" className="text-[11px] text-danger-foreground">
              {validationError}
            </p>
          ) : null}

          <ErrorAlert title="Unable to create conversation" error={createError} />

          <div className="flex items-center justify-end gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isCreating}
              onClick={() => {
                setTitleDraft("");
                setValidationError(null);
                onToggleCreateForm(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isCreating}>
              {isCreating ? (
                <>
                  <Loader2 className="animate-spin" />
                  Creating…
                </>
              ) : (
                <>
                  <Plus />
                  Create
                </>
              )}
            </Button>
          </div>
        </form>
      ) : null}

      {isLoading ? (
        <div
          className="flex flex-1 flex-col gap-2 py-2"
          aria-live="polite"
          aria-busy="true"
        >
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Loading conversations…</span>
          </div>
          <div className="h-12 animate-pulse rounded-md bg-muted/60" />
          <div className="h-12 animate-pulse rounded-md bg-muted/60" />
          <div className="h-12 animate-pulse rounded-md bg-muted/60" />
        </div>
      ) : isError ? (
        <ErrorAlert
          title="Unable to load conversations"
          error={error}
          onRetry={onRetry}
        />
      ) : conversations.length === 0 ? (
        <EmptyPanelState
          icon={<MessageSquare className="h-5 w-5" />}
          title="No conversations yet"
          description="Create a conversation to start asking the AI Supervisor about your goals and study plans."
          className="min-h-[180px]"
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {isFetching ? (
            <div
              className="flex items-center gap-1.5 text-[11px] text-muted-foreground"
              aria-live="polite"
            >
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>Refreshing…</span>
            </div>
          ) : null}

          <ul
            aria-label="Conversations"
            className="flex min-h-0 flex-1 flex-col gap-1 overflow-auto pr-0.5"
          >
            {conversations.map((conversation) => {
              const isSelected = conversation.id === selectedConversationId;
              const displayTitle = getConversationDisplayTitle(conversation);

              return (
                <li key={conversation.id}>
                  <button
                    type="button"
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => onSelectConversation(conversation.id)}
                    className={cn(
                      "flex w-full flex-col gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isSelected
                        ? "border-primary/40 bg-accent text-accent-foreground"
                        : "border-transparent hover:bg-accent/50",
                    )}
                  >
                    <span className="truncate text-xs font-medium">
                      {displayTitle}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      Updated {formatChatTimestamp(conversation.updated_at)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {total > limit ? (
            <div className="border-t pt-2">
              <PaginationControls
                offset={offset}
                limit={limit}
                itemCount={conversations.length}
                total={total}
                onOffsetChange={onOffsetChange}
              />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
