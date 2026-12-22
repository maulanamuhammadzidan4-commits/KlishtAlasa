import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createConversation,
  DEFAULT_MESSAGES_LIMIT,
  getConversation,
  listConversations,
  listMessages,
  sendMessage,
} from "@/features/chat/api";
import type { ApiListResponse } from "@/types/api";
import type {
  ChatMessage,
  ConversationListParams,
  CreateConversationInput,
  MessageCreateInput,
  MessageListParams,
} from "@/types/chat";

export const chatKeys = {
  all: ["conversations"] as const,
  lists: () => [...chatKeys.all, "list"] as const,
  list: (params: ConversationListParams) =>
    [...chatKeys.lists(), params] as const,
  details: () => [...chatKeys.all, "detail"] as const,
  detail: (conversationId: string) =>
    [...chatKeys.details(), conversationId] as const,
  messagesAll: (conversationId: string) =>
    [...chatKeys.detail(conversationId), "messages"] as const,
  messages: (conversationId: string, params: MessageListParams) =>
    [...chatKeys.messagesAll(conversationId), params] as const,
};

export function useConversationsQuery(params: ConversationListParams) {
  return useQuery({
    queryKey: chatKeys.list(params),
    queryFn: () => listConversations(params),
  });
}

export function useConversationQuery(conversationId: string | null) {
  return useQuery({
    queryKey: chatKeys.detail(conversationId ?? ""),
    queryFn: () => getConversation(conversationId as string),
    enabled: Boolean(conversationId),
  });
}

export function useMessagesQuery(
  conversationId: string | null,
  params: MessageListParams = { limit: DEFAULT_MESSAGES_LIMIT, offset: 0 },
) {
  return useQuery({
    queryKey: chatKeys.messages(conversationId ?? "", params),
    queryFn: () => listMessages(conversationId as string, params),
    enabled: Boolean(conversationId),
  });
}

export function useCreateConversationMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CreateConversationInput) =>
      createConversation(payload),
    onSuccess: (response) => {
      queryClient.setQueryData(chatKeys.detail(response.data.id), response);
      return queryClient.invalidateQueries({ queryKey: chatKeys.lists() });
    },
  });
}

export function useSendMessageMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      conversationId,
      payload,
    }: {
      conversationId: string;
      payload: MessageCreateInput;
    }) => sendMessage(conversationId, payload),
    onSuccess: (response, variables) => {
      const { conversationId } = variables;
      const { user_message, assistant_message } = response.data;

      queryClient.setQueriesData<ApiListResponse<ChatMessage>>(
        { queryKey: chatKeys.messagesAll(conversationId) },
        (existing) => {
          if (!existing) {
            return existing;
          }
          const isLastPage =
            existing.meta.offset + existing.data.length >= existing.meta.total;
          if (!isLastPage) {
            return {
              ...existing,
              meta: {
                ...existing.meta,
                total: existing.meta.total + 2,
              },
            };
          }
          const hasPair = existing.data.some(
            (msg) => msg.id === user_message.id || msg.id === assistant_message.id,
          );
          if (hasPair) {
            return existing;
          }
          return {
            data: [...existing.data, user_message, assistant_message],
            meta: {
              ...existing.meta,
              total: existing.meta.total + 2,
            },
          };
        },
      );

      return Promise.all([
        queryClient.invalidateQueries({
          queryKey: chatKeys.messagesAll(conversationId),
        }),
        queryClient.invalidateQueries({
          queryKey: chatKeys.detail(conversationId),
        }),
        queryClient.invalidateQueries({ queryKey: chatKeys.lists() }),
      ]);
    },
  });
}
