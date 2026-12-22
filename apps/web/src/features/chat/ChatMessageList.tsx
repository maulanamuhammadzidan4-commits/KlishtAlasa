import { useEffect, useRef } from "react";
import { Bot, BookOpen, Loader2, MessageSquare, User } from "lucide-react";

import {
  EmptyPanelState,
  ErrorAlert,
  PaginationControls,
} from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { ChatMarkdown } from "@/features/chat/ChatMarkdown";
import { formatChatTimestamp } from "@/features/chat/format";
import { cn } from "@/lib/utils";
import type { ChatMessage, ContextUsed } from "@/types/chat";

const NEAR_BOTTOM_THRESHOLD_PX = 96;

export interface ChatMessageListProps {
  conversationId: string;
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
    parts.push(`${contextUsed.activity_days}d activity summary`);
  }
  if (contextUsed.source_chunks > 0) {
    parts.push(
      `${contextUsed.source_chunks} excerpt${contextUsed.source_chunks === 1 ? "" : "s"}`,
    );
  }
  return parts;
}

function MessageItem({
  message,
  animateEnter,
}: {
  message: ChatMessage;
  animateEnter: boolean;
}) {
  const isUser = message.role === "user";
  const citations =
    !isUser && message.citations?.length ? message.citations : [];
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
        "flex min-w-0 flex-col gap-1.5",
        isUser ? "items-end" : "items-start",
        animateEnter && "chat-message-enter",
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
          "min-w-0 max-w-[85%] overflow-hidden rounded-lg px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs sm:max-w-[78%]",
          isUser
            ? "bg-primary text-primary-foreground"
            : "border bg-card text-card-foreground",
        )}
      >
        {isUser ? (
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        ) : (
          <ChatMarkdown content={message.content} />
        )}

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

function PendingAssistantMessage() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="chat-message-enter flex min-w-0 flex-col items-start gap-1.5"
    >
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Bot className="h-3 w-3" />
        <span className="font-medium text-foreground">AI Supervisor</span>
      </div>
      <div className="flex items-center gap-2.5 rounded-lg border bg-card px-3.5 py-2.5 text-xs text-muted-foreground shadow-2xs">
        <span className="flex items-center gap-1" aria-hidden="true">
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/70 [animation-delay:-0.3s] motion-reduce:animate-none" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/70 [animation-delay:-0.15s] motion-reduce:animate-none" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/70 motion-reduce:animate-none" />
        </span>
        <span>AI sedang memproses...</span>
      </div>
    </div>
  );
}

export function ChatMessageList({
  conversationId,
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
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const seenMessageIdsRef = useRef<Set<string>>(new Set());
  const lastConversationIdRef = useRef<string>(conversationId);
  const hasHydratedConversationRef = useRef(false);

  // Reset tracking when switching conversations so initial load does not animate old history.
  if (lastConversationIdRef.current !== conversationId) {
    lastConversationIdRef.current = conversationId;
    seenMessageIdsRef.current = new Set();
    hasHydratedConversationRef.current = false;
    isNearBottomRef.current = true;
  }

  const newMessageIds = new Set<string>();
  if (hasHydratedConversationRef.current) {
    for (const message of messages) {
      if (!seenMessageIdsRef.current.has(message.id)) {
        newMessageIds.add(message.id);
      }
    }
  }

  useEffect(() => {
    if (!isLoading && !isError) {
      hasHydratedConversationRef.current = true;
      for (const message of messages) {
        seenMessageIdsRef.current.add(message.id);
      }
    }
  }, [isError, isLoading, messages]);

  useEffect(() => {
    if (isSending || isNearBottomRef.current) {
      if (typeof bottomRef.current?.scrollIntoView === "function") {
        bottomRef.current.scrollIntoView({ block: "end" });
      }
    }
  }, [conversationId, messages.length, isSending]);

  function handleScroll() {
    const container = scrollContainerRef.current;
    if (!container) {
      return;
    }
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    isNearBottomRef.current = distanceFromBottom <= NEAR_BOTTOM_THRESHOLD_PX;
  }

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

      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-3.5"
      >
        {isFetching && messages.length > 0 && !isSending ? (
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
            <MessageItem
              key={message.id}
              message={message}
              animateEnter={newMessageIds.has(message.id)}
            />
          ))
        )}

        {isSending ? <PendingAssistantMessage /> : null}

        <div ref={bottomRef} />
      </div>
    </div>
  );
}
