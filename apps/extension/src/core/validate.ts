import { normalizeHostname } from "./domain";
import type { ActivityEventPayload } from "./types";

export const MAX_EVENT_MS = 24 * 60 * 60 * 1000; // API rejects longer intervals
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BROWSER_RE = /^[a-z][a-z0-9-]{1,31}$/;
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/;

function parseUtc(value: unknown): number | null {
  if (typeof value !== "string" || !ISO_UTC_RE.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Client-side check of an event against the API rules. Returns an error code
 * (never event content) or null when valid. Events failing this are never
 * queued: the API rejects a whole batch if one event is invalid.
 */
export function validateEvent(event: unknown): string | null {
  if (typeof event !== "object" || event === null) return "not_an_object";
  const e = event as Record<string, unknown>;
  const keys = Object.keys(e).sort().join(",");
  if (keys !== "browser,domain,ended_at,event_id,started_at") return "unexpected_fields";
  if (typeof e.event_id !== "string" || !UUID_RE.test(e.event_id)) return "invalid_event_id";
  if (typeof e.browser !== "string" || !BROWSER_RE.test(e.browser)) return "invalid_browser";
  if (typeof e.domain !== "string" || normalizeHostname(e.domain) !== e.domain) return "invalid_domain";
  const start = parseUtc(e.started_at);
  const end = parseUtc(e.ended_at);
  if (start === null || end === null) return "invalid_timestamp";
  if (end <= start) return "non_positive_interval";
  if (end - start > MAX_EVENT_MS) return "interval_too_long";
  return null;
}

export function isValidEvent(event: unknown): event is ActivityEventPayload {
  return validateEvent(event) === null;
}
