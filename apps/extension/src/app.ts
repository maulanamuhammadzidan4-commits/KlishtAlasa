/**
 * Wiring: browser events -> tracker (what is in the foreground), alarm ->
 * heartbeat + delivery. Tracking and delivery are independent modules; only this
 * file connects them. All listeners are registered synchronously at startup, as
 * Manifest V3 service workers require.
 */

import type { ExtensionApi } from "./browser/api";
import { createForegroundSource } from "./browser/foreground";
import { createBadge } from "./browser/badge";
import { createSessionMarker } from "./browser/session";
import { createLocalStore } from "./browser/storage";
import { SETTINGS_KEY } from "./core/config";
import { loadSettings } from "./core/config";
import { PolicyService } from "./core/policy";
import { domainFromUrl } from "./core/domain";
import { DeliveryService, type FlushReport } from "./core/delivery";
import { assessHealth, type HealthReport } from "./core/health";
import { createLogger, describeError, type LogSink } from "./core/log";
import { CORRUPT_PREFIX, DEAD_PREFIX, EVENT_PREFIX } from "./core/queue";
import { ForegroundTracker } from "./core/tracker";
import type { Clock } from "./core/types";
import type { Settings } from "./core/types";

export const TICK_ALARM = "klishtalasa-tick";
export const TICK_PERIOD_MINUTES = 1;
/**
 * Safety net against missed browser events. Chromium on Linux does not always fire
 * windows.onFocusChanged when another application takes focus, although
 * windows.getAll() reports the window as unfocused. While a session is open we
 * therefore re-check the real state every few seconds (an extension API call also
 * keeps an MV3 service worker alive). The same poll is the heartbeat that bounds
 * what a crash can lose. Worst case error: one poll interval. The interval is
 * constant on purpose: an adaptive (slower when idle) schedule leaves a session that
 * was just opened by an event without a heartbeat for up to the idle interval.
 */
export const POLL_MS = 3_000;
/** Late re-check after focus events: the reported state can lag the event slightly. */
export const SETTLE_MS = 400;

export type RuntimeMessage = { type: "flush-now" } | { type: "settings-changed" } | { type: "get-health" };

export interface AppOptions {
  api: ExtensionApi;
  /** Value sent as `browser` in every event (build target: "chrome" | "firefox"). */
  browserName: string;
  clock?: Clock;
  fetchFn?: typeof fetch;
  newId?: () => string;
  sink?: LogSink;
  random?: () => number;
  /** Timer used for polling/settling (tests inject a no-op and drive `pollOnce` themselves). */
  schedule?: (fn: () => void, ms: number) => void;
}

export function createApp(options: AppOptions) {
  const { api, browserName } = options;
  const clock: Clock = options.clock ?? { now: () => Date.now() };
  const store = createLocalStore(api);

  // The logger redacts the stored token wherever it might appear.
  let secrets: string[] = [];
  const refreshSecrets = async (): Promise<void> => {
    const raw = await store.get<{ token?: unknown }>(SETTINGS_KEY);
    secrets = typeof raw?.token === "string" ? [raw.token] : [];
  };
  const log = createLogger({ secrets: () => secrets, sink: options.sink });

  const policy = new PolicyService(store, clock, options.fetchFn ?? ((input, init) => fetch(input, init)));
  const foreground = createForegroundSource(api);
  const enforcedForeground = {
    getForegroundUrl: async (): Promise<string | null> => {
      const url = await foreground.getForegroundUrl();
      await policy.ready();
      const host = domainFromUrl(url);
      return host && policy.isBlocked(host) ? null : url;
    },
  };
  const tracker = new ForegroundTracker({
    source: enforcedForeground,
    session: createSessionMarker(api),
    store,
    clock,
    newId: options.newId ?? (() => crypto.randomUUID()),
    browser: browserName,
    log,
  });
  const delivery = new DeliveryService({
    store,
    clock,
    fetchFn: options.fetchFn ?? ((input, init) => fetch(input, init)),
    log,
    random: options.random,
  });
  const schedule = options.schedule ?? ((fn: () => void, ms: number): void => void setTimeout(fn, ms));

  const guarded = async (label: string, work: () => Promise<unknown>): Promise<void> => {
    try {
      await work();
    } catch (error) {
      log.error(`${label} failed`, { error: describeError(error) });
    }
  };

  /** Heartbeat (keeps the open session alive for crash/sleep recovery), then deliver. */
  const tick = (): Promise<void> =>
    guarded("tick", async () => {
      await refreshSecrets();
      await policy.sync(await loadSettings(store));
      await tracker.trigger("heartbeat");
      await delivery.flush();
      await collectHealth(true); // full storage scan once a minute
    });

  const ensureAlarm = (): Promise<void> =>
    guarded("alarm setup", async () => {
      if (!(await api.alarms.get(TICK_ALARM))) {
        api.alarms.create(TICK_ALARM, {
          periodInMinutes: TICK_PERIOD_MINUTES,
          delayInMinutes: TICK_PERIOD_MINUTES,
        });
      }
    });

  const badge = createBadge(api);

  /** Cheap part (in memory) is refreshed constantly; the storage scan only once a minute / on demand. */
  let scan = { pendingEvents: null as number | null, deadEvents: null as number | null, bytesInUse: null as number | null, quotaBytes: null as number | null, storageReadError: null as string | null };

  const collectHealth = async (rescan: boolean): Promise<HealthReport> => {
    if (rescan) {
      try {
        const keys = Object.keys(await store.getAll());
        const area = api.storage.local;
        let bytesInUse: number | null = null;
        try {
          bytesInUse = typeof area.getBytesInUse === "function" ? await area.getBytesInUse(null) : null;
        } catch {
          bytesInUse = null;
        }
        scan = {
          pendingEvents: keys.filter((k) => k.startsWith(EVENT_PREFIX)).length,
          deadEvents: keys.filter((k) => k.startsWith(DEAD_PREFIX) || k.startsWith(CORRUPT_PREFIX)).length,
          bytesInUse,
          quotaBytes: typeof area.QUOTA_BYTES === "number" ? area.QUOTA_BYTES : null,
          storageReadError: null,
        };
      } catch (error) {
        scan = { ...scan, pendingEvents: null, deadEvents: null, storageReadError: describeError(error) };
      }
    }
    let state = null;
    try {
      state = await delivery.getState();
    } catch {
      state = null;
    }
    const report = assessHealth({ tracker: tracker.getHealth(), delivery: state, policy: policy.getHealth(), ...scan });
    badge.show(report.level, report.issues[0] ?? "");
    return report;
  };

  /** One re-check of the real foreground state. */
  const pollOnce = async (): Promise<void> => {
    await tracker.trigger("poll");
    await collectHealth(false); // in-memory tracker health only: updates the badge quickly
  };

  let polling = false;
  const pollLoop = (): void => {
    void guarded("poll", async () => {
      await pollOnce();
    }).then(() => schedule(pollLoop, POLL_MS)); // keep polling even after a failed round
  };

  const handleMessage = async (message: RuntimeMessage): Promise<FlushReport | HealthReport | null> => {
    await refreshSecrets();
    if (message.type === "get-health") return collectHealth(true);
    if (message.type === "settings-changed") {
      await policy.sync(await loadSettings(store));
      await delivery.resetBackoff();
    }
    if (message.type === "flush-now" || message.type === "settings-changed") {
      const report = await delivery.flush({ force: true });
      await collectHealth(true);
      return report;
    }
    return null;
  };

  /** Register every listener synchronously, then reconcile once. */
  function start(): void {
    const trigger = (reason: string) => (): void => {
      void tracker.trigger(reason);
    };

    api.tabs.onActivated.addListener(trigger("tab.activated"));
    api.tabs.onUpdated.addListener((_tabId, change, tab) => {
      if (change.url !== undefined && tab.active) void tracker.trigger("tab.navigated");
    });
    api.tabs.onRemoved.addListener(trigger("tab.removed"));
    api.tabs.onReplaced.addListener(trigger("tab.replaced"));
    api.tabs.onDetached.addListener(trigger("tab.detached"));
    api.tabs.onAttached.addListener(trigger("tab.attached"));
    // Focus events also schedule a late re-check (the state can lag the event).
    const triggerAndSettle = (reason: string) => (): void => {
      void tracker.trigger(reason);
      schedule(() => void tracker.trigger(`${reason}.settle`), SETTLE_MS);
    };
    api.windows.onFocusChanged.addListener(triggerAndSettle("window.focus"));
    api.windows.onRemoved.addListener(triggerAndSettle("window.removed"));

    api.runtime.onStartup.addListener(() => {
      void tracker.trigger("startup", { restart: true });
      void ensureAlarm();
    });
    api.action?.onClicked.addListener(() => {
      void api.runtime.openOptionsPage?.();
    });
    api.runtime.onInstalled.addListener(() => {
      void tracker.trigger("installed");
      void ensureAlarm();
    });
    api.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === TICK_ALARM) return tick(); // returned promise lets tests await it
      return undefined;
    });
    api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      const type = (message as { type?: unknown } | null)?.type;
      if (type !== "flush-now" && type !== "settings-changed" && type !== "get-health") return false;
      handleMessage(message as RuntimeMessage).then(
        (report) => sendResponse(type === "get-health" ? { ok: true, health: report } : { ok: true, report }),
        (error: unknown) => sendResponse({ ok: false, error: describeError(error) }),
      );
      return true; // asynchronous response
    });

    // The worker may have been woken by any of the events above or restarted.
    void tracker.trigger("wake");
    void ensureAlarm();
    void refreshSecrets();
    void loadSettings(store).then((settings: Settings | null) => policy.sync(settings));
    if (!polling) {
      polling = true;
      pollLoop();
    }
  }

  return { tracker, delivery, policy, store, log, start, tick, pollOnce, handleMessage, refreshSecrets, collectHealth };
}

export type App = ReturnType<typeof createApp>;
