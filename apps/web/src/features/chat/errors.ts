import { ApiClientError } from "@/lib/api-client";

export interface DescribedChatError {
  title: string;
  message: string;
  hint?: string;
  retryable: boolean;
  tone: "warning" | "danger";
}

function formatRetryAfter(retryAfter: string | undefined): string | undefined {
  if (!retryAfter) {
    return undefined;
  }
  const seconds = Number(retryAfter);
  if (Number.isFinite(seconds) && seconds > 0) {
    return `Wait about ${Math.ceil(seconds)} second${Math.ceil(seconds) === 1 ? "" : "s"} before retrying.`;
  }
  return `Retry after ${retryAfter}.`;
}

/**
 * Translates backend error codes from docs/API.md into client-safe UI feedback
 * without ever inventing secrets, provider payloads, or fallback actions.
 */
export function describeChatError(error: Error): DescribedChatError {
  if (!(error instanceof ApiClientError)) {
    return {
      title: "Unable to send message",
      message: error.message || "Request failed.",
      retryable: true,
      tone: "danger",
    };
  }

  switch (error.code) {
    case "AI_DISABLED":
      return {
        title: "AI Supervisor is disabled",
        message:
          error.message ||
          "External AI is disabled. Your conversation history remains available.",
        hint: "Your message was not added to history. Enable external AI on the backend to receive replies.",
        retryable: false,
        tone: "warning",
      };
    case "AI_PROVIDER_NOT_CONFIGURED":
      return {
        title: "AI provider not configured",
        message:
          error.message || "The chat AI provider is not configured on the backend.",
        hint: "Configure the required provider environment variable on the backend (never in the frontend). Your message was not saved.",
        retryable: false,
        tone: "warning",
      };
    case "AI_PROVIDER_AUTH_FAILED":
      return {
        title: "AI provider authentication failed",
        message:
          error.message || "The AI provider rejected the configured credentials.",
        hint: "Verify the backend provider credentials and try again. Your message was not saved.",
        retryable: false,
        tone: "danger",
      };
    case "AI_RATE_LIMITED":
      return {
        title: "AI provider rate limited",
        message:
          error.message ||
          "The AI provider is rate limiting requests. Try again later.",
        hint:
          formatRetryAfter(error.retryAfter) ??
          "Your message draft is preserved so you can resend shortly.",
        retryable: true,
        tone: "warning",
      };
    case "AI_PROVIDER_TIMEOUT":
      return {
        title: "AI provider timed out",
        message:
          error.message || "The AI provider did not respond in time.",
        hint: "Your message was not saved. Retry to send it again.",
        retryable: true,
        tone: "danger",
      };
    case "AI_PROVIDER_UNAVAILABLE":
      return {
        title: "AI provider unavailable",
        message: error.message || "The AI provider is currently unavailable.",
        hint: "Your message was not saved. Retry once the provider is reachable.",
        retryable: true,
        tone: "danger",
      };
    case "AI_INVALID_RESPONSE":
      return {
        title: "Unusable AI response",
        message:
          error.message ||
          "The AI provider returned a response that could not be used.",
        hint: "Nothing was saved to history. You can retry sending your message.",
        retryable: true,
        tone: "danger",
      };
    case "AI_PROVIDER_REJECTED_INPUT":
      return {
        title: "Message rejected by AI provider",
        message:
          error.message || "The AI provider could not process this input.",
        hint: "Edit your message and try again. Nothing was saved to history.",
        retryable: false,
        tone: "danger",
      };
    case "SOURCE_NOT_READY":
      return {
        title: "Selected source is not ready",
        message: error.message || "One or more selected sources are not ready.",
        hint: "Wait for processing to finish or remove the source before resending.",
        retryable: true,
        tone: "warning",
      };
    case "CONFLICT":
      return {
        title: "Conversation updated concurrently",
        message:
          error.message ||
          "Another message was added to this conversation at the same time.",
        hint: "Refresh or retry sending your message.",
        retryable: true,
        tone: "warning",
      };
    case "VALIDATION_ERROR":
      return {
        title: "Invalid message",
        message: error.message || "The request is invalid.",
        retryable: false,
        tone: "danger",
      };
    case "NOT_FOUND":
      return {
        title: "Conversation not found",
        message: error.message || "The selected conversation no longer exists.",
        retryable: false,
        tone: "danger",
      };
    case "NETWORK_ERROR":
      return {
        title: "API server unreachable",
        message: error.message,
        hint: "Your message draft is preserved so you can resend once the backend is reachable.",
        retryable: true,
        tone: "danger",
      };
    default:
      return {
        title: "Unable to send message",
        message: error.message || "Request failed.",
        hint: "Your message was not added to history.",
        retryable: error.status >= 500 || error.status === 429,
        tone: "danger",
      };
  }
}
