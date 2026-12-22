/** TypeScript contract matching services/api/app/schemas/conversation.py and docs/API.md. */

export type MessageRole = "user" | "assistant";

export type MessageGrounding = "documents" | "general";

export interface Conversation {
  id: string;
  title: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateConversationInput {
  title?: string | null;
}

export interface ConversationListParams {
  limit?: number;
  offset?: number;
}

export interface MessageListParams {
  limit?: number;
  offset?: number;
}

export interface MessageCreateInput {
  content: string;
  source_ids?: string[];
  include_goals?: boolean;
  activity_days?: number | null;
  activity_domain_limit?: number;
}

export interface Citation {
  label: string;
  source_id: string;
  source_title: string;
  chunk_id: string;
  locator: string | null;
}

export interface ContextUsed {
  goals: number;
  activity_days: number | null;
  source_chunks: number;
}

export interface UsageRead {
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  reported_by: "provider";
}

export interface ChatMessage {
  id: string;
  seq: number;
  role: MessageRole;
  content: string;
  created_at: string;
  grounding?: MessageGrounding | null;
  citations?: Citation[] | null;
  context_used?: ContextUsed | null;
  model?: string | null;
  usage?: UsageRead | null;
}

export interface SendMessageResult {
  user_message: ChatMessage;
  assistant_message: ChatMessage;
}
