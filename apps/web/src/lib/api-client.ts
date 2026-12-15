import { env } from "@/lib/env";
import type { ApiErrorPayload, ApiErrorResponse } from "@/types/api";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorPayload["details"];
  readonly requestId?: string;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = payload.code;
    this.details = payload.details;
    this.requestId = payload.request_id;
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

  const response = await fetch(buildApiUrl(path), {
    ...init,
    headers: {
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");
  const parsedBody = isJson ? ((await response.json()) as unknown) : null;

  if (!response.ok) {
    const errorPayload =
      parsedBody &&
      typeof parsedBody === "object" &&
      "error" in parsedBody &&
      parsedBody.error
        ? (parsedBody as ApiErrorResponse).error
        : {
            code: `HTTP_${response.status}`,
            message: response.statusText || "Request failed.",
          };

    throw new ApiClientError(response.status, errorPayload);
  }

  return parsedBody as T;
}
