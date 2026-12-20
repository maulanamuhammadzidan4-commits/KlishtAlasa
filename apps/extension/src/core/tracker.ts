/**
 * Foreground tracker: turns "what is in the foreground right now?" into
 * completed, non-overlapping intervals.
 *
 * Design:
 *  - Every browser event only TRIGGERS a reconcile; the tracker then asks the
 *    foreground source for the ground truth (focused window's active tab) instead
 *    of trusting event order. Reconciles run strictly one at a time, so only one
 *    session can be open and sessions can never overlap.
 *  - The open session is persisted (with a heartbeat) so a stopped MV3 service
 *    worker, browser crash/restart or machine sleep can be reconciled later.
 *  - Closing a session and opening the next one are ONE atomic storage write.
 *  - No idle detection. Foreground time is not attention.
 *  - Storage failures never drop a finished session: if the atomic write fails (quota,
 *    I/O), the completed events are kept in memory with their fixed event_id and written
 *    again on every following reconcile; the failure is exposed via getHealth(). If the
 *    in-memory backlog reaches MAX_UNPERSISTED_EVENTS tracking PAUSES (no new session is
 *    opened) instead of discarding anything, and resumes when storage works again.
 */

import { domainFromUrl } from "./domain";
import { describeError, type Logger } from "./log";
import { eventKey } from "./queue";
import type { ActivityEventPayload, Clock, KeyValueStore } from "./types";
import { validateEvent } from "./validate";

export const CURRENT_KEY = "tracker.current";
/** Longest single event we emit; longer foreground stretches are split (API max is 24 h). */
export const MAX_SEGMENT_MS = 60 * 60 * 1000;
/** Sessions shorter than this carry no whole second and are dropped as noise. */
export const MIN_SESSION_MS = 1000;
/** Heartbeat gap after which we assume the browser/computer was not running (sleep, crash). */
export const GAP_MS = 3 * 60 * 1000;
/** In-memory backlog (storage write failing) at which tracking pauses. Nothing is dropped. */
export const MAX_UNPERSISTED_EVENTS = 1000;

export interface TrackerHealth {
  /** Last storage write error, or null when the last write succeeded. */
  writeError: string | null;
  /** Last unexpected read/processing error, or null. */
  readError: string | null;
  /** Completed events that exist only in memory because they could not be written. */
  unpersistedEvents: number;
  /** True while tracking is paused because storage keeps failing. */
  paused: boolean;
}

export interface ForegroundSource {
  /** URL of the active tab in the focused browser window, or null when none. */
  getForegroundUrl(): Promise<string | null>;
}

export interface OpenSession {
  eventId: string; // fixed at open so a crash + re-close can never create a second event
  domain: string;
  startedAtMs: number;
  lastSeenAtMs: number;
}

export interface SessionMarker {
  /** True the first time it is called in a browser session (i.e. after a browser restart). */
  claim(): Promise<boolean>;
}

export interface TrackerDeps {
  source: ForegroundSource;
  session: SessionMarker;
  store: KeyValueStore;
  clock: Clock;
  newId: () => string;
  browser: string;
  log: Logger;
}

export class ForegroundTracker {
  private chain: Promise<void> = Promise.resolve();
  /** Closed, valid events that could not be written yet (kept until they are). */
  private readonly unpersisted = new Map<string, ActivityEventPayload>();
  /** Authoritative open session while storage writes fail (undefined: use storage). */
  private memoryCurrent: OpenSession | null | undefined = undefined;
  private writeError: string | null = null;
  private readError: string | null = null;

  constructor(private readonly deps: TrackerDeps) {}

  getHealth(): TrackerHealth {
    return {
      writeError: this.writeError,
      readError: this.readError,
      unpersistedEvents: this.unpersisted.size,
      paused: this.isPaused(),
    };
  }

  private isPaused(): boolean {
    return this.writeError !== null && this.unpersisted.size >= MAX_UNPERSISTED_EVENTS;
  }

  /**
   * Request a reconcile. The timestamp is captured NOW (when the browser event
   * fired), not when the async work later runs.
   * `restart: true` (browser startup) ends any persisted session at its last
   * heartbeat, because the browser was not running in between.
   */
  trigger(reason: string, options: { restart?: boolean } = {}): Promise<void> {
    const receivedAt = this.deps.clock.now();
    const run = this.chain.then(async () => {
      try {
        await this.reconcile(receivedAt, reason, options.restart === true);
        this.readError = null;
      } catch (error) {
        // e.g. storage cannot be read: nothing was changed, the next trigger retries. Make it visible.
        this.readError = describeError(error);
        this.deps.log.error("tracker reconcile failed", { reason, error: this.readError });
      }
    });
    this.chain = run;
    return this.chain;
  }

  /** Resolves when all triggered reconciles have finished (for tests and shutdown). */
  idle(): Promise<void> {
    return this.chain;
  }

  private async loadCurrent(): Promise<OpenSession | null> {
    if (this.memoryCurrent !== undefined) return this.memoryCurrent;
    const raw = await this.deps.store.get<OpenSession | null>(CURRENT_KEY);
    if (
      raw &&
      typeof raw.eventId === "string" &&
      typeof raw.domain === "string" &&
      Number.isFinite(raw.startedAtMs) &&
      Number.isFinite(raw.lastSeenAtMs)
    ) {
      return raw;
    }
    return null;
  }

  private toEvent(session: OpenSession, endMs: number): ActivityEventPayload | null {
    if (!(endMs - session.startedAtMs >= MIN_SESSION_MS)) return null; // also false for NaN
    let event: ActivityEventPayload;
    try {
      event = {
        event_id: session.eventId,
        browser: this.deps.browser,
        domain: session.domain,
        started_at: new Date(session.startedAtMs).toISOString(),
        ended_at: new Date(endMs).toISOString(),
      };
    } catch {
      this.deps.log.warn("dropped session with invalid timestamp");
      return null;
    }
    const problem = validateEvent(event);
    if (problem !== null) {
      this.deps.log.warn("dropped invalid session", { reason: problem });
      return null;
    }
    return event;
  }

  private async reconcile(receivedAt: number, reason: string, restart: boolean): Promise<void> {
    const { source, store, log } = this.deps;
    // A fresh browser session means the browser was not running since the last heartbeat.
    const freshBrowserSession = await this.deps.session.claim().catch(() => false);
    const treatAsRestart = restart || freshBrowserSession;
    let url: string | null;
    try {
      url = await source.getForegroundUrl();
    } catch (error) {
      log.warn("foreground lookup failed", { reason, error: describeError(error) });
      return; // keep the stored session untouched; the next trigger/heartbeat retries
    }
    const domain = domainFromUrl(url);
    const stored = await this.loadCurrent();
    let current = stored;
    // Never move backwards (system clock changes, out-of-order triggers).
    const at = current ? Math.max(receivedAt, current.lastSeenAtMs) : receivedAt;
    const events: ActivityEventPayload[] = [];

    const close = (endMs: number): void => {
      if (current) {
        const event = this.toEvent(current, endMs);
        if (event) events.push(event);
      }
      current = null;
    };

    if (current && (treatAsRestart || at - current.lastSeenAtMs > GAP_MS)) {
      close(current.lastSeenAtMs); // not running in between: credit only up to the last heartbeat
    }
    if (current && current.domain !== domain) close(at);
    if (current && at - current.startedAtMs >= MAX_SEGMENT_MS) close(at);

    if (!current && domain && !this.isPaused()) {
      current = { eventId: this.deps.newId(), domain, startedAtMs: at, lastSeenAtMs: at };
    } else if (current) {
      current = { ...current, lastSeenAtMs: at };
    }

    if (events.length === 0 && current === null && stored === null && this.unpersisted.size === 0) return; // nothing changed: no write
    const entries: Record<string, unknown> = { [CURRENT_KEY]: current };
    for (const event of this.unpersisted.values()) entries[eventKey(event.event_id)] = event; // retry backlog
    for (const event of events) entries[eventKey(event.event_id)] = event;
    try {
      await store.setMany(entries); // close + open (+ backlog) in one atomic write
      if (this.writeError !== null) {
        log.info("storage writable again", { persistedBacklog: this.unpersisted.size });
      }
      this.unpersisted.clear();
      this.memoryCurrent = undefined;
      this.writeError = null;
    } catch (error) {
      // Keep everything: finished sessions in memory (same event_id), the open session as memoryCurrent.
      for (const event of events) this.unpersisted.set(event.event_id, event);
      this.memoryCurrent = current;
      this.writeError = describeError(error);
      log.error("storage write failed: events held in memory", {
        error: this.writeError,
        unpersisted: this.unpersisted.size,
        paused: this.isPaused(),
      });
      return;
    }
    if (events.length > 0) {
      log.info("session closed", { reason, events: events.length });
    }
  }
}
