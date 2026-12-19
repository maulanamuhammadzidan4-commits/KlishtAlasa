import { describeError, type Logger } from "./log";
import type { ActivityEventPayload, KeyValueStore } from "./types";
import { validateEvent } from "./validate";

/** One storage key per event: enqueue/remove are single atomic operations (no read-modify-write races). */
export const EVENT_PREFIX = "evt:";
export const DEAD_PREFIX = "dead:";
export const MAX_QUEUE_EVENTS = 10_000;
export const MAX_DEAD_EVENTS = 500;

export const eventKey = (eventId: string): string => `${EVENT_PREFIX}${eventId}`;

/** Pending events ordered oldest first. Corrupt entries are removed, never sent. */
export async function listPendingEvents(
  store: KeyValueStore,
  log?: Logger,
): Promise<ActivityEventPayload[]> {
  let all: Record<string, unknown>;
  try {
    all = await store.getAll();
  } catch (error) {
    log?.error("queue read failed", { error: describeError(error) });
    return [];
  }
  const events: ActivityEventPayload[] = [];
  const corrupt: string[] = [];
  for (const [key, value] of Object.entries(all)) {
    if (!key.startsWith(EVENT_PREFIX)) continue;
    if (validateEvent(value) === null) events.push(value as ActivityEventPayload);
    else corrupt.push(key);
  }
  if (corrupt.length > 0) {
    await store.remove(corrupt);
    log?.warn("dropped corrupt queue entries", { count: corrupt.length });
  }
  return events.sort(
    (a, b) => a.started_at.localeCompare(b.started_at) || a.event_id.localeCompare(b.event_id),
  );
}

export async function countPending(store: KeyValueStore): Promise<{ pending: number; dead: number }> {
  const keys = Object.keys(await store.getAll());
  return {
    pending: keys.filter((k) => k.startsWith(EVENT_PREFIX)).length,
    dead: keys.filter((k) => k.startsWith(DEAD_PREFIX)).length,
  };
}
