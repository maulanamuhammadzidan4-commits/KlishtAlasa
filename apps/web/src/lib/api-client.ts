import { env } from "@/lib/env";
import type { ApiErrorPayload, ApiErrorResponse } from "@/types/api";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorPayload["details"];
  readonly requestId?: string;
  readonly retryAfter?: string;

  constructor(
    status: number,
    payload: ApiErrorPayload,
    retryAfter?: string | null,
  ) {
    super(payload.message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = payload.code;
    this.details = payload.details;
    this.requestId = payload.request_id;
    this.retryAfter = retryAfter?.trim() || undefined;
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
}

function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${env.apiBaseUrl}${normalizedPath}`;
}

/**
 * Minimal typed HTTP client targeting the FastAPI backend.
 * Feature modules should call documented endpoints through this wrapper.
 */
export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { body, headers, ...init } = options;

  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), {
      ...init,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (error instanceof ApiClientError) {
      throw error;
    }
    throw new ApiClientError(0, {
      code: "NETWORK_ERROR",
      message:
        "Cannot reach the KlishtAlasa API server. Verify the backend is running and reachable.",
    });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");
  let parsedBody: unknown = null;
  if (isJson) {
    try {
      parsedBody = (await response.json()) as unknown;
    } catch {
      parsedBody = null;
    }
  }

  if (!response.ok) {
    const errorPayload = extractErrorPayload(response, parsedBody);
    throw new ApiClientError(
      response.status,
      errorPayload,
      response.headers.get("retry-after"),
    );
  }

  return parsedBody as T;
}

function extractErrorPayload(
  response: Response,
  parsedBody: unknown,
): ApiErrorPayload {
  if (parsedBody && typeof parsedBody === "object") {
    if ("error" in parsedBody && parsedBody.error) {
      return (parsedBody as ApiErrorResponse).error;
    }
    if ("detail" in parsedBody) {
      const detail = (parsedBody as { detail: unknown }).detail;
      if (typeof detail === "string") {
        return {
          code: `HTTP_${response.status}`,
          message: detail,
        };
      }
      if (Array.isArray(detail)) {
        return {
          code: `HTTP_${response.status}`,
          message: "Validation failed.",
          details: detail.map((item) => {
            if (item && typeof item === "object") {
              const loc =
                "loc" in item && Array.isArray(item.loc)
                  ? item.loc.map(String).join(".")
                  : "request";
              const msg =
                "msg" in item ? String(item.msg) : "Invalid value.";
              return { field: loc, issue: msg };
            }
            return { field: "request", issue: String(item) };
          }),
        };
      }
    }
  }

  return {
    code: `HTTP_${response.status}`,
    message: response.statusText || "Request failed.",
  };
}
