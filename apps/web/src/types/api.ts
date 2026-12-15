/** Shared REST envelope types matching docs/API.md conventions. */

export interface ApiPaginationMeta {
  limit: number;
  offset: number;
  total: number;
}

export interface ApiSuccessResponse<T> {
  data: T;
}

export interface ApiListResponse<T> {
  data: T[];
  meta: ApiPaginationMeta;
}

export interface ApiErrorDetail {
  field: string;
  issue: string;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: ApiErrorDetail[];
  request_id?: string;
}

export interface ApiErrorResponse {
  error: ApiErrorPayload;
}
