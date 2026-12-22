import type { Conversation } from "@/types/chat";

export function getConversationDisplayTitle(conversation: Conversation): string {
  const trimmed = conversation.title?.trim();
  return trimmed ? trimmed : "Untitled conversation";
}

export function formatChatTimestamp(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return isoTimestamp;
  }

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
