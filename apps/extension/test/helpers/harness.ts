import { TICK_ALARM, createApp, type App } from "../../src/app";
import { SETTINGS_KEY } from "../../src/core/config";
import { EVENT_PREFIX } from "../../src/core/queue";
import type { ActivityEventPayload } from "../../src/core/types";
import { FakeBrowser, FakeClock, collectingSink } from "./fakes";

export const TOKEN = "t".repeat(8) + "SECRET-TOKEN-VALUE-0123456789abcdef";
export const API = "http://127.0.0.1:8000/api/v1";

export interface Recorded {
  url: string;
  init: RequestInit;
  body: { events: ActivityEventPayload[] };
}

export type FetchHandler = (req: Recorded, call: number) => Response | Promise<Response>;

export const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const confirmAll: FetchHandler = ({ body }) =>
  json(200, { data: { received: body.events.length, accepted: body.events.length, duplicates: 0 } });

export function makeId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

export function setup(
  options: {
    browser?: FakeBrowser;
    clock?: FakeClock;
    handler?: FetchHandler;
    configured?: boolean;
    browserName?: string;
    idStart?: number;
    /** Use a different transport (integration tests pass the real network `fetch`). */
    fetchFn?: typeof fetch;
    apiBase?: string;
    token?: string;
    policyHandler?: FetchHandler;
  } = {},
) {
  const clock = options.clock ?? new FakeClock();
  const browser = options.browser ?? new FakeBrowser();
  const { lines, sink } = collectingSink();
  const requests: Recorded[] = [];
  let handler: FetchHandler = options.handler ?? confirmAll;
  let ids = options.idStart ?? 0;

  const recordingFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/extension/policies")) {
      if (!options.policyHandler) return json(200, {
        data: {
          generated_at: new Date(clock.now()).toISOString(),
          snapshot: "0".repeat(64),
          policies: [],
          blocked_domains: [],
        },
      });
      const rec: Recorded = {
        url,
        init: init ?? {},
        body: { events: [] },
      };
      return options.policyHandler(rec, 0);
    }
    const rec: Recorded = {
      url: String(input),
      init: init ?? {},
      body: JSON.parse(String(init?.body ?? "{}")) as { events: ActivityEventPayload[] },
    };
    requests.push(rec);
    if (options.fetchFn) return options.fetchFn(input, init);
    return handler(rec, requests.length);
  };
  const fetchFn = recordingFetch;

  if (options.configured !== false) {
    browser.disk[SETTINGS_KEY] = { apiBaseUrl: options.apiBase ?? API, token: options.token ?? TOKEN };
  }

  const app: App = createApp({
    api: browser.api,
    browserName: options.browserName ?? "chrome",
    clock,
    fetchFn,
    newId: () => makeId(++ids),
    sink,
    random: () => 0.5,
    schedule: () => undefined, // tests drive polling explicitly via `poll()`
  });
  app.start();

  /** Pending (not yet delivered) events, oldest first. */
  const pending = (): ActivityEventPayload[] =>
    Object.entries(browser.disk)
      .filter(([k]) => k.startsWith(EVENT_PREFIX))
      .map(([, v]) => v as ActivityEventPayload)
      .sort((a, b) => a.started_at.localeCompare(b.started_at));

  /** Advance time like real life: the 1-minute alarm fires in between. */
  const wait = async (ms: number): Promise<void> => {
    let left = ms;
    while (left > 0) {
      const step = Math.min(60_000, left);
      clock.advance(step);
      left -= step;
      await browser.fireAlarm(TICK_ALARM);
    }
    await app.tracker.idle();
  };

  const settle = (): Promise<void> => app.tracker.idle();

  /** Advance time while the in-worker poll runs every `stepMs` (and the alarm every minute). */
  const waitPolling = async (ms: number, stepMs = 3_000): Promise<void> => {
    let left = ms;
    let sinceTick = 0;
    while (left > 0) {
      const step = Math.min(stepMs, left);
      clock.advance(step);
      left -= step;
      sinceTick += step;
      await app.pollOnce();
      if (sinceTick >= 60_000) {
        sinceTick = 0;
        await browser.fireAlarm(TICK_ALARM);
      }
    }
    await app.tracker.idle();
  };

  return {
    clock, browser, app, requests, lines, pending, wait, waitPolling, settle,
    setHandler: (h: FetchHandler) => {
      handler = h;
    },
  };
}

const BASE_MS = Date.UTC(2026, 11, 16, 8, 0, 0);

/** A valid event; index controls id, domain and time so ordering is predictable. */
export function makeEvent(i: number, overrides: Partial<ActivityEventPayload> = {}): ActivityEventPayload {
  return {
    event_id: makeId(1000 + i),
    browser: "chrome",
    domain: `site${i}.example.org`,
    started_at: new Date(BASE_MS + i * 60_000).toISOString(),
    ended_at: new Date(BASE_MS + i * 60_000 + 30_000).toISOString(),
    ...overrides,
  };
}

export function seed(browser: FakeBrowser, events: ActivityEventPayload[]): void {
  for (const e of events) browser.disk[`${EVENT_PREFIX}${e.event_id}`] = e;
}
