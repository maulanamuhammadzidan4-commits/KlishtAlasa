import { useEffect, useMemo, useRef, useState } from "react";
import { MessageSquare, Plus } from "lucide-react";

import {
  EmptyPanelState,
  ErrorAlert,
  PageHeader,
  WorkspacePanel,
} from "@/components/layout";
import { Button } from "@/components/ui/button";
import {
  ChatComposer,
  ChatMessageList,
  ConversationListPanel,
  DEFAULT_CONVERSATIONS_LIMIT,
  DEFAULT_MESSAGES_LIMIT,
  formatChatTimestamp,
  getConversationDisplayTitle,
  useConversationQuery,
  useConversationsQuery,
  useCreateConversationMutation,
  useMessagesQuery,
  useSendMessageMutation,
} from "@/features/chat";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { clampPageOffset } from "@/lib/pagination";
import type { CreateConversationInput } from "@/types/chat";

export const DEFAULT_ACTIVITY_CONTEXT_DAYS = 7;

export function ChatPage() {
  useDocumentTitle("AI Supervisor");

  const [conversationOffset, setConversationOffset] = useState(0);
  const [selectedConversationId, setSelectedConversationId] = useState<
    string | null
  >(null);
  const [messagesOffset, setMessagesOffset] = useState(0);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [activityDays, setActivityDays] = useState<number | null>(
    DEFAULT_ACTIVITY_CONTEXT_DAYS,
  );
  const sendingInFlightRef = useRef(false);

  const conversationsParams = useMemo(
    () => ({
      limit: DEFAULT_CONVERSATIONS_LIMIT,
      offset: conversationOffset,
    }),
    [conversationOffset],
  );

  const messagesParams = useMemo(
    () => ({
      limit: DEFAULT_MESSAGES_LIMIT,
      offset: messagesOffset,
    }),
    [messagesOffset],
  );

  const conversationsQuery = useConversationsQuery(conversationsParams);
  const selectedConversationQuery = useConversationQuery(selectedConversationId);
  const messagesQuery = useMessagesQuery(selectedConversationId, messagesParams);
  const createConversationMutation = useCreateConversationMutation();
  const sendMessageMutation = useSendMessageMutation();

  const conversations = useMemo(
    () => conversationsQuery.data?.data ?? [],
    [conversationsQuery.data?.data],
  );
  const conversationsMeta = conversationsQuery.data?.meta;
  const totalConversations = conversationsMeta?.total ?? 0;

  const clampedConversationOffset = useMemo(() => {
    if (
      !conversationsMeta ||
      conversationsMeta.offset !== conversationOffset ||
      conversationsMeta.limit !== DEFAULT_CONVERSATIONS_LIMIT
    ) {
      return conversationOffset;
    }
    return clampPageOffset(
      conversationOffset,
      DEFAULT_CONVERSATIONS_LIMIT,
      conversationsMeta.total,
    );
  }, [conversationOffset, conversationsMeta]);

  useEffect(() => {
    if (clampedConversationOffset !== conversationOffset) {
      setConversationOffset(clampedConversationOffset);
    }
  }, [clampedConversationOffset, conversationOffset]);

  const messages = useMemo(
    () => messagesQuery.data?.data ?? [],
    [messagesQuery.data?.data],
  );
  const messagesMeta = messagesQuery.data?.meta;
  const totalMessages = messagesMeta?.total ?? 0;

  const clampedMessagesOffset = useMemo(() => {
    if (
      !messagesMeta ||
      messagesMeta.offset !== messagesOffset ||
      messagesMeta.limit !== DEFAULT_MESSAGES_LIMIT
    ) {
      return messagesOffset;
    }
    return clampPageOffset(
      messagesOffset,
      DEFAULT_MESSAGES_LIMIT,
      messagesMeta.total,
    );
  }, [messagesMeta, messagesOffset]);

  useEffect(() => {
    if (clampedMessagesOffset !== messagesOffset) {
      setMessagesOffset(clampedMessagesOffset);
    }
  }, [clampedMessagesOffset, messagesOffset]);

  const activeConversation = useMemo(() => {
    if (selectedConversationQuery.data?.data) {
      return selectedConversationQuery.data.data;
    }
    if (!selectedConversationId) {
      return null;
    }
    return (
      conversations.find((item) => item.id === selectedConversationId) ?? null
    );
  }, [conversations, selectedConversationId, selectedConversationQuery.data]);

  function handleSelectConversation(conversationId: string) {
    if (conversationId === selectedConversationId) {
      return;
    }
    sendMessageMutation.reset();
    setMessagesOffset(0);
    setSelectedConversationId(conversationId);
  }

  function handleOpenCreateForm() {
    createConversationMutation.reset();
    setShowCreateForm(true);
  }

  async function handleCreateConversation(
    payload: CreateConversationInput,
  ): Promise<boolean> {
    try {
      const response = await createConversationMutation.mutateAsync(payload);
      sendMessageMutation.reset();
      setMessagesOffset(0);
      setConversationOffset(0);
      setSelectedConversationId(response.data.id);
      setShowCreateForm(false);
      return true;
    } catch {
      return false;
    }
  }

  async function handleSendMessage(content: string): Promise<boolean> {
    if (!selectedConversationId || sendingInFlightRef.current) {
      return false;
    }

    sendingInFlightRef.current = true;
    try {
      const payload =
        activityDays === null
          ? { content }
          : { content, activity_days: activityDays };

      const response = await sendMessageMutation.mutateAsync({
        conversationId: selectedConversationId,
        payload,
      });

      const assistantSeq = response.data.assistant_message.seq;
      const targetOffset =
        Math.floor(Math.max(0, assistantSeq - 1) / DEFAULT_MESSAGES_LIMIT) *
        DEFAULT_MESSAGES_LIMIT;
      if (targetOffset !== messagesOffset) {
        setMessagesOffset(targetOffset);
      }

      return true;
    } catch {
      return false;
    } finally {
      sendingInFlightRef.current = false;
    }
  }

  const isSendingToActive =
    sendMessageMutation.isPending &&
    sendMessageMutation.variables?.conversationId === selectedConversationId;
  const activeSendError =
    sendMessageMutation.variables?.conversationId === selectedConversationId
      ? sendMessageMutation.error
      : null;

  const activeTitle = activeConversation
    ? getConversationDisplayTitle(activeConversation)
    : "Conversation";
  const activeSubtitle = activeConversation
    ? `Created ${formatChatTimestamp(activeConversation.created_at)} · Updated ${formatChatTimestamp(activeConversation.updated_at)}`
    : "Select or create a conversation to begin";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="AI Supervisor"
        badge={
          conversationsQuery.isSuccess
            ? `${totalConversations} conversation${totalConversations === 1 ? "" : "s"}`
            : undefined
        }
        description="Discuss study goals and planning with the AI Supervisor"
        actions={
          <Button type="button" size="sm" onClick={handleOpenCreateForm}>
            <Plus />
            New Conversation
          </Button>
        }
      />

      <div className="min-h-0 flex-1 overflow-auto p-3.5">
        <div className="grid min-h-0 grid-cols-1 gap-3.5 lg:h-full lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)]">
          <aside aria-label="Conversation list" className="min-h-0">
            <WorkspacePanel
              title="Conversations"
              subtitle="Most recently active first"
              icon={<MessageSquare className="h-3.5 w-3.5" />}
              className="h-full max-h-[360px] lg:max-h-none"
              contentClassName="flex flex-col overflow-hidden"
            >
              <ConversationListPanel
                conversations={conversations}
                total={totalConversations}
                limit={DEFAULT_CONVERSATIONS_LIMIT}
                offset={conversationOffset}
                selectedConversationId={selectedConversationId}
                isLoading={
                  conversationsQuery.isLoading ||
                  clampedConversationOffset !== conversationOffset
                }
                isFetching={conversationsQuery.isFetching}
                isError={conversationsQuery.isError}
                error={conversationsQuery.error}
                isCreating={createConversationMutation.isPending}
                createError={createConversationMutation.error}
                showCreateForm={showCreateForm}
                onToggleCreateForm={(open) => {
                  if (!open) {
                    createConversationMutation.reset();
                  }
                  setShowCreateForm(open);
                }}
                onCreateConversation={handleCreateConversation}
                onSelectConversation={handleSelectConversation}
                onOffsetChange={setConversationOffset}
                onRetry={() => {
                  void conversationsQuery.refetch();
                }}
              />
            </WorkspacePanel>
          </aside>

          <section aria-label="Chat thread" className="min-h-0">
            <WorkspacePanel
              title={activeTitle}
              subtitle={activeSubtitle}
              icon={<MessageSquare className="h-3.5 w-3.5" />}
              className="h-full min-h-[460px] lg:min-h-0"
              contentClassName="flex flex-col overflow-hidden p-0"
            >
              {!selectedConversationId ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6">
                  <EmptyPanelState
                    icon={<MessageSquare className="h-6 w-6" />}
                    title="Select a conversation"
                    description="Choose an existing conversation on the left, or start a new one to chat with the AI Supervisor."
                    className="h-auto w-full max-w-md"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleOpenCreateForm}
                  >
                    <Plus />
                    Start New Conversation
                  </Button>
                </div>
              ) : selectedConversationQuery.isError && !activeConversation ? (
                <div className="p-3.5">
                  <ErrorAlert
                    title="Unable to load conversation"
                    error={selectedConversationQuery.error}
                    onRetry={() => {
                      void selectedConversationQuery.refetch();
                    }}
                  />
                </div>
              ) : (
                <>
                  <ChatMessageList
                    conversationId={selectedConversationId}
                    messages={messages}
                    total={totalMessages}
                    limit={DEFAULT_MESSAGES_LIMIT}
                    offset={messagesOffset}
                    isLoading={
                      messagesQuery.isLoading ||
                      clampedMessagesOffset !== messagesOffset
                    }
                    isFetching={messagesQuery.isFetching}
                    isError={messagesQuery.isError}
                    error={messagesQuery.error}
                    isSending={isSendingToActive}
                    onOffsetChange={setMessagesOffset}
                    onRetry={() => {
                      void messagesQuery.refetch();
                    }}
                  />
                  <ChatComposer
                    key={selectedConversationId}
                    isSending={isSendingToActive}
                    sendError={activeSendError}
                    activityDays={activityDays}
                    onActivityDaysChange={setActivityDays}
                    onSend={handleSendMessage}
                    onDismissError={() => sendMessageMutation.reset()}
                  />
                </>
              )}
            </WorkspacePanel>
          </section>
        </div>
      </div>
    </div>
  );
}
