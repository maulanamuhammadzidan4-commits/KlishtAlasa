import { useEffect, useRef } from "react";
import { Bot, BookOpen, Loader2, MessageSquare, User } from "lucide-react";

import {
  EmptyPanelState,
  ErrorAlert,
  PaginationControls,
} from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { formatChatTimestamp } from "@/features/chat/format";
import { cn } from "@/lib/utils";
import type { ChatMessage, ContextUsed } from "@/types/chat";

export interface ChatMessageListProps {
  messages: ChatMessage[];
  total: number;
  limit: number;
  offset: number;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: Error | null;
  isSending: boolean;
  onOffsetChange: (nextOffset: number) => void;
  onRetry: () => void;
}

function formatContextSummary(contextUsed: ContextUsed): string[] {
  const parts: string[] = [];
  if (contextUsed.goals > 0) {
    parts.push(
      `${contextUsed.goals} active goal${contextUsed.goals === 1 ? "" : "s"}`,
    );
  }
  if (contextUsed.activity_days !== null) {
    parts.push(
      `${contextUsed.activity_days}d activity summary`,
    );
  }
  if (contextUsed.source_chunks > 0) {
    parts.push(
      `${contextUsed.source_chunks} excerpt${contextUsed.source_chunks === 1 ? "" : "s"}`,
    );
  }
  return parts;
}

function MessageItem({ message }: { message: ChatMessage }) {
  const isUser = message.role === "user";
  const citations = !isUser && message.citations?.length ? message.citations : [];
  const contextParts =
    !isUser && message.context_used
      ? formatContextSummary(message.context_used)
      : [];
  const totalTokens =
    !isUser &&
    message.usage?.reported_by === "provider" &&
    message.usage.total_tokens !== null
      ? message.usage.total_tokens
      : null;

  return (
    <article
      data-role={message.role}
      aria-label={isUser ? "User message" : "Assistant message"}
      className={cn(
        "flex flex-col gap-1.5",
        isUser ? "items-end" : "items-start",
      )}
    >
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        {isUser ? (
          <>
            <span className="font-medium text-foreground">You</span>
            <User className="h-3 w-3" />
          </>
        ) : (
          <>
            <Bot className="h-3 w-3" />
            <span className="font-medium text-foreground">AI Supervisor</span>
          </>
        )}
        <span>·</span>
        <time dateTime={message.created_at}>
          {formatChatTimestamp(message.created_at)}
        </time>
      </div>

      <div
        className={cn(
          "max-w-[85%] rounded-lg px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs sm:max-w-[78%]",
          isUser
            ? "bg-primary text-primary-foreground"
            : "border bg-card text-card-foreground",
        )}
      >
        <p className="whitespace-pre-wrap break-words">{message.content}</p>

        {!isUser &&
        (message.model ||
          message.grounding ||
          contextParts.length > 0 ||
          totalTokens !== null) ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t pt-2 text-[10px] text-muted-foreground">
            {message.model ? (
              <Badge variant="outline" className="font-mono text-[10px]">
                {message.model}
              </Badge>
            ) : null}
            {message.grounding ? (
              <Badge
                variant={
                  message.grounding === "documents" ? "secondary" : "muted"
                }
                className="text-[10px]"
              >
                {message.grounding === "documents"
                  ? "Grounded in documents"
                  : "General response"}
              </Badge>
            ) : null}
            {contextParts.length > 0 ? (
              <span>Context: {contextParts.join(", ")}</span>
            ) : null}
            {totalTokens !== null ? (
              <span>{totalTokens.toLocaleString()} tokens</span>
            ) : null}
          </div>
        ) : null}

        {citations.length > 0 ? (
          <div
            aria-label="Citations"
            className="mt-2 rounded-md border bg-muted/30 p-2"
          >
            <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              <BookOpen className="h-3 w-3" />
              <span>Citations</span>
            </div>
            <ul className="space-y-1 text-[11px]">
              {citations.map((citation) => (
                <li
                  key={`${citation.label}-${citation.chunk_id}`}
                  className="flex flex-wrap items-baseline gap-1.5"
                >
                  <Badge variant="outline" className="font-mono text-[10px]">
                    [{citation.label}]
                  </Badge>
                  <span className="font-medium text-foreground">
                    {citation.source_title}
                  </span>
                  {citation.locator ? (
                    <span className="text-muted-foreground">
                      ({citation.locator})
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function ChatMessageList({
  messages,
  total,
  limit,
  offset,
  isLoading,
  isFetching,
  isError,
  error,
  isSending,
  onOffsetChange,
  onRetry,
}: ChatMessageListProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof bottomRef.current?.scrollIntoView === "function") {
      bottomRef.current.scrollIntoView({ block: "end" });
    }
  }, [messages.length, isSending]);

  if (isLoading) {
    return (
      <div
        className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-xs text-muted-foreground"
        aria-live="polite"
        aria-busy="true"
      >
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading message history…</span>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-3.5">
        <ErrorAlert
          title="Unable to load messages"
          error={error}
          onRetry={onRetry}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {total > limit ? (
        <div className="border-b bg-muted/20 px-3.5 py-1.5">
          <PaginationControls
            offset={offset}
            limit={limit}
            itemCount={messages.length}
            total={total}
            onOffsetChange={onOffsetChange}
          />
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-3.5">
        {isFetching && messages.length > 0 ? (
          <div
            className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground"
            aria-live="polite"
          >
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>Syncing messages…</span>
          </div>
        ) : null}

        {messages.length === 0 && !isSending ? (
          <EmptyPanelState
            icon={<MessageSquare className="h-5 w-5" />}
            title="No messages yet"
            description="Send a message below to start this conversation. Your active goals are included by default."
            className="min-h-[200px]"
          />
        ) : (
          messages.map((message) => (
            <MessageItem key={message.id} message={message} />
          ))
        )}

        {isSending ? (
          <div
            aria-live="polite"
            className="flex items-center gap-2 self-start rounded-lg border bg-card px-3.5 py-2.5 text-xs text-muted-foreground"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Waiting for AI Supervisor reply…</span>
          </div>
        ) : null}

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
