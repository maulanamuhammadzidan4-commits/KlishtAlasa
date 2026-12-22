import { apiRequest } from "@/lib/api-client";
import type { ApiListResponse, ApiSuccessResponse } from "@/types/api";
import type {
  ChatMessage,
  Conversation,
  ConversationListParams,
  CreateConversationInput,
  MessageCreateInput,
  MessageListParams,
  SendMessageResult,
} from "@/types/chat";

export const DEFAULT_CONVERSATIONS_LIMIT = 50;
export const DEFAULT_MESSAGES_LIMIT = 100;
export const MAX_CONVERSATION_TITLE_LENGTH = 120;
export const MAX_MESSAGE_CONTENT_LENGTH = 8000;

function buildPaginationQuery(
  params: { limit?: number; offset?: number },
  defaultLimit: number,
): string {
  const searchParams = new URLSearchParams();
  searchParams.set("limit", String(params.limit ?? defaultLimit));
  searchParams.set("offset", String(params.offset ?? 0));
  return searchParams.toString();
}

export async function listConversations(
  params: ConversationListParams = {},
): Promise<ApiListResponse<Conversation>> {
  const query = buildPaginationQuery(params, DEFAULT_CONVERSATIONS_LIMIT);
  return apiRequest<ApiListResponse<Conversation>>(`/conversations?${query}`);
}

export async function createConversation(
  payload: CreateConversationInput = {},
): Promise<ApiSuccessResponse<Conversation>> {
  return apiRequest<ApiSuccessResponse<Conversation>>("/conversations", {
    method: "POST",
    body: payload,
  });
}

export async function getConversation(
  conversationId: string,
): Promise<ApiSuccessResponse<Conversation>> {
  return apiRequest<ApiSuccessResponse<Conversation>>(
    `/conversations/${encodeURIComponent(conversationId)}`,
  );
}

export async function listMessages(
  conversationId: string,
  params: MessageListParams = {},
): Promise<ApiListResponse<ChatMessage>> {
  const query = buildPaginationQuery(params, DEFAULT_MESSAGES_LIMIT);
  return apiRequest<ApiListResponse<ChatMessage>>(
    `/conversations/${encodeURIComponent(conversationId)}/messages?${query}`,
  );
}

export async function sendMessage(
  conversationId: string,
  payload: MessageCreateInput,
): Promise<ApiSuccessResponse<SendMessageResult>> {
  return apiRequest<ApiSuccessResponse<SendMessageResult>>(
    `/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: "POST",
      body: payload,
    },
  );
}
