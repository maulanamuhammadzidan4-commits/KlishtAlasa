/**
 * Event delivery to the local backend.
 *
 * - Events leave the queue ONLY after the server confirms them: HTTP 200 whose
 *   counts add up (accepted + duplicates === events sent). Nothing else deletes a
 *   valid event: no age limit, no count cap, no dead-letter expiry.
 * - Same event_id and payload on every attempt (idempotency); the server reports
 *   already-stored events as duplicates, which also counts as confirmed.
 * - Failures back off exponentially (capped, with jitter). Nothing is retried
 *   in a tight loop; the next attempt time is persisted.
 * - 401/403 never drops data and backs off for a long time; fixing the
 *   settings resets the backoff.
 * - Events the server permanently rejects (409/422/413 for a single event) are
 *   quarantined under `dead:` (kept, never retried, never deleted by the extension).
 * - Browser-storage failures are reported (`result: "storage"`), never mistaken
 *   for an empty queue or a success.
 */

import { loadSettings } from "./config";
import { describeError, type Logger } from "./log";
import { DEAD_PREFIX, EVENT_PREFIX, eventKey, listPendingEvents } from "./queue";
import type { ActivityEventPayload, Clock, KeyValueStore, Settings } from "./types";

export const STATE_KEY = "delivery.state";
export const MAX_BATCH_EVENTS = 100; // API limit
export const BASE_BACKOFF_MS = 60_000;
export const MAX_BACKOFF_MS = 30 * 60_000;
export const AUTH_BACKOFF_MS = 15 * 60_000;
export const REQUEST_TIMEOUT_MS = 15_000;
const QUARANTINE_CIRCUIT_BREAKER = 5;

export type DeliveryResult =
  | "idle"
  | "ok"
  | "not_configured"
  | "backoff"
  | "network"
  | "auth"
  | "server"
  | "protocol"
  | "storage"; // the browser's storage could not be read or updated

export interface DeliveryState {
  failures: number;
  nextAttemptAt: number;
  lastAttemptAt: number | null;
  lastSuccessAt: number | null;
  lastResult: DeliveryResult;
  lastStatus: number | null;
  quarantined: number;
}

export interface FlushReport {
  result: DeliveryResult;
  sent: number;
  quarantined: number;
  /** Events still queued, or null when the queue could not be read. */
  remaining: number | null;
}

const INITIAL_STATE: DeliveryState = {
  failures: 0,
  nextAttemptAt: 0,
  lastAttemptAt: null,
  lastSuccessAt: null,
  lastResult: "idle",
  lastStatus: null,
  quarantined: 0,
};

type Outcome =
  | { kind: "confirmed" }
  | { kind: "network" }
  | { kind: "protocol" }
  | { kind: "status"; status: number };

export interface DeliveryDeps {
  store: KeyValueStore;
  clock: Clock;
  fetchFn: typeof fetch;
  log: Logger;
  random?: () => number;
}

export class DeliveryService {
  private running: Promise<FlushReport> | null = null;
  private readonly random: () => number;

  constructor(private readonly deps: DeliveryDeps) {
    this.random = deps.random ?? Math.random;
  }

  async getState(): Promise<DeliveryState> {
    const stored = await this.deps.store.get<Partial<DeliveryState>>(STATE_KEY);
    return { ...INITIAL_STATE, ...(stored ?? {}) };
  }

  /** Best effort: a failing state write must never break delivery (it is only status information). */
  private async saveState(state: DeliveryState): Promise<void> {
    try {
      await this.deps.store.setMany({ [STATE_KEY]: state });
    } catch (error) {
      this.deps.log.warn("could not save delivery state", { error: describeError(error) });
    }
  }

  /** Called when settings change: try again immediately instead of waiting out a long backoff. */
  async resetBackoff(): Promise<void> {
    const state = await this.getState();
    await this.saveState({ ...state, failures: 0, nextAttemptAt: 0 });
  }

  flush(options: { force?: boolean } = {}): Promise<FlushReport> {
    if (this.running) return this.running; // never two concurrent flushes
    this.running = this.doFlush(options.force === true).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private backoffDelay(failures: number): number {
    const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** Math.max(0, failures - 1));
    return Math.round(exp * (0.8 + 0.4 * this.random())); // +-20% jitter
  }

  private async pendingCount(): Promise<number | null> {
    try {
      const keys = Object.keys(await this.deps.store.getAll());
      return keys.filter((k) => k.startsWith(EVENT_PREFIX)).length;
    } catch {
      return null;
    }
  }

  private async fail(
    state: DeliveryState,
    result: DeliveryResult,
    status: number | null,
    report: Omit<FlushReport, "result" | "remaining">,
  ): Promise<FlushReport> {
    const now = this.deps.clock.now();
    const failures = state.failures + 1;
    let delay = this.backoffDelay(failures);
    if (result === "auth") delay = Math.max(delay, AUTH_BACKOFF_MS);
    await this.saveState({
      ...state,
      failures,
      nextAttemptAt: now + delay,
      lastAttemptAt: now,
      lastResult: result,
      lastStatus: status,
      quarantined: state.quarantined + report.quarantined,
    });
    this.deps.log.warn("delivery failed", { result, status, failures, retryInMs: delay });
    return { ...report, result, remaining: await this.pendingCount() };
  }

  private async quarantine(event: ActivityEventPayload, status: number): Promise<void> {
    // Copy first, delete second: if anything fails in between the event exists twice, never zero times.
    await this.deps.store.setMany({ [`${DEAD_PREFIX}${event.event_id}`]: { ...event, status } });
    await this.deps.store.remove([eventKey(event.event_id)]);
    this.deps.log.warn("event quarantined (kept locally, will not be retried)", { status });
  }

  private async post(settings: Settings, events: ActivityEventPayload[]): Promise<Outcome> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await this.deps.fetchFn(`${settings.apiBaseUrl}/extension/activity-events`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${settings.token}`,
        },
        body: JSON.stringify({ events }),
        credentials: "omit",
        cache: "no-store",
        redirect: "error", // never forward the token to a redirect target
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      });
      if (response.status !== 200) return { kind: "status", status: response.status };
      const body: unknown = await response.json().catch(() => null);
      const data = (body as { data?: Record<string, unknown> } | null)?.data;
      const confirmed =
        data !== undefined &&
        data !== null &&
        data.received === events.length &&
        Number.isInteger(data.accepted) &&
        Number.isInteger(data.duplicates) &&
        (data.accepted as number) + (data.duplicates as number) === events.length;
      return confirmed ? { kind: "confirmed" } : { kind: "protocol" };
    } catch (error) {
      this.deps.log.warn("request failed", { error: describeError(error) });
      return { kind: "network" };
    } finally {
      clearTimeout(timer);
    }
  }

  private async doFlush(force: boolean): Promise<FlushReport> {
    const { store, clock, log } = this.deps;
    const report = { sent: 0, quarantined: 0 };
    let state: DeliveryState;
    let settings: Settings | null;
    try {
      state = await this.getState();
      settings = await loadSettings(store);
    } catch (error) {
      // Storage unreadable before we even know the settings: report it, send nothing, lose nothing.
      log.error("cannot read delivery state or settings", { error: describeError(error) });
      return { ...report, result: "storage", remaining: null };
    }

    if (settings === null) {
      await this.saveState({ ...state, lastResult: "not_configured" });
      return { ...report, result: "not_configured", remaining: await this.pendingCount() };
    }
    if (!force && state.nextAttemptAt > clock.now()) {
      return { ...report, result: "backoff", remaining: await this.pendingCount() };
    }

    let events: ActivityEventPayload[];
    try {
      events = await listPendingEvents(store, log);
    } catch (error) {
      log.error("cannot read the event queue", { error: describeError(error) });
      return this.fail(state, "storage", null, report);
    }
    let batchSize = MAX_BATCH_EVENTS;

    try {
      while (events.length > 0) {
        const batch = events.slice(0, batchSize);
        const outcome = await this.post(settings, batch);

        if (outcome.kind === "confirmed") {
          // Only after the server confirmed. If this removal fails the events stay queued and are
          // simply re-sent later; the server reports them as duplicates (idempotent).
          await store.remove(batch.map((e) => eventKey(e.event_id)));
          report.sent += batch.length;
          events = events.slice(batch.length);
          continue;
        }
        if (outcome.kind === "network") return await this.fail(state, "network", null, report);
        if (outcome.kind === "protocol") return await this.fail(state, "protocol", 200, report);

        const { status } = outcome;
        if (status === 401 || status === 403) return await this.fail(state, "auth", status, report);
        if (status === 413 && batch.length > 1) {
          batchSize = Math.max(1, Math.floor(batch.length / 2)); // body too large: send smaller batches
          continue;
        }
        if (status === 409 || status === 422 || status === 413) {
          // Batches are atomic server-side: isolate the offending event(s) one by one.
          if (batch.length === 1) {
            await this.quarantine(batch[0] as ActivityEventPayload, status);
            report.quarantined += 1;
            events = events.slice(1);
          } else {
            batchSize = 1;
          }
          if (report.quarantined >= QUARANTINE_CIRCUIT_BREAKER) {
            return await this.fail(state, "protocol", status, report); // looks systemic: stop, keep the rest
          }
          continue;
        }
        // 429 and all 5xx responses are transient server failures. The 503
        // case also covers a backend that deliberately disables ingestion.
        if (status === 429 || (status >= 500 && status <= 599)) {
          return await this.fail(state, "server", status, report);
        }
        // Unknown responses remain transient rather than deleting or quarantining events.
        return await this.fail(state, "server", status, report);
      }
    } catch (error) {
      // Storage failed while removing confirmed events or quarantining: report it, lose nothing.
      log.error("cannot update the event queue", { error: describeError(error) });
      return this.fail(state, "storage", null, report);
    }

    const now = clock.now();
    await this.saveState({
      ...state,
      failures: 0,
      nextAttemptAt: 0,
      lastAttemptAt: now,
      lastSuccessAt: report.sent > 0 || state.lastSuccessAt === null ? now : state.lastSuccessAt,
      lastResult: "ok",
      lastStatus: 200,
      quarantined: state.quarantined + report.quarantined,
    });
    if (report.sent > 0) log.info("events delivered", { count: report.sent });
    return { ...report, result: "ok", remaining: 0 };
  }
}
