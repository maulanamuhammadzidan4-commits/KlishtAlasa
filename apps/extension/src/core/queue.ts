import { describeError, type Logger } from "./log";
import type { ActivityEventPayload, KeyValueStore } from "./types";
import { validateEvent } from "./validate";

/**
 * One storage key per event: enqueue/remove are single atomic operations (no read-modify-write races).
 *
 * Retention policy: a valid event is removed ONLY after the server confirmed it. There is no
 * count cap that drops events. The only limit is the browser's own storage quota, and hitting it is
 * reported explicitly (see health.ts) instead of discarding data.
 */
export const EVENT_PREFIX = "evt:";
/** Events the server permanently rejected (409/422/413). Kept, never retried, never deleted by us. */
export const DEAD_PREFIX = "dead:";
/** Entries under `evt:` that fail validation. Kept for inspection, never sent, never deleted by us. */
export const CORRUPT_PREFIX = "corrupt:";
/** Warn (do not delete) when this many events are waiting for delivery. */
export const QUEUE_WARN_EVENTS = 10_000;

export const eventKey = (eventId: string): string => `${EVENT_PREFIX}${eventId}`;

/**
 * Pending events ordered oldest first. Entries that fail validation are MOVED to `corrupt:` (kept,
 * never sent, counted in the health report), not deleted: a validation rule that is stricter than
 * the server's must never turn into silent data loss. THROWS when storage cannot be read, so callers can
 * report a storage failure instead of mistaking it for an empty queue.
 */
export async function listPendingEvents(
  store: KeyValueStore,
  log?: Logger,
): Promise<ActivityEventPayload[]> {
  const all = await store.getAll();
  const events: ActivityEventPayload[] = [];
  const corrupt: [string, unknown][] = [];
  for (const [key, value] of Object.entries(all)) {
    if (!key.startsWith(EVENT_PREFIX)) continue;
    if (validateEvent(value) === null) events.push(value as ActivityEventPayload);
    else corrupt.push([key, value]);
  }
  if (corrupt.length > 0) {
    try {
      // copy first, delete second: never zero copies
      await store.setMany(Object.fromEntries(corrupt.map(([k, v]) => [`${CORRUPT_PREFIX}${k.slice(EVENT_PREFIX.length)}`, v])));
      await store.remove(corrupt.map(([k]) => k));
      log?.warn("unreadable queue entries kept aside (not sent, not deleted)", { count: corrupt.length });
    } catch (error) {
      log?.warn("could not move unreadable queue entries aside", { error: describeError(error) });
    }
  }
  return events.sort(
    (a, b) => a.started_at.localeCompare(b.started_at) || a.event_id.localeCompare(b.event_id),
  );
}

export async function countPending(store: KeyValueStore): Promise<{ pending: number; dead: number }> {
  const keys = Object.keys(await store.getAll());
  return {
    pending: keys.filter((k) => k.startsWith(EVENT_PREFIX)).length,
    dead: keys.filter((k) => k.startsWith(DEAD_PREFIX) || k.startsWith(CORRUPT_PREFIX)).length,
  };
}
