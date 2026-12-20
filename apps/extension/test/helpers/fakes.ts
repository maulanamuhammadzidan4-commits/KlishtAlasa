import type { ExtensionApi, TabInfo, WindowInfo } from "../../src/browser/api";
import type { LogSink } from "../../src/core/log";

export class FakeClock {
  t = Date.UTC(2026, 11, 16, 9, 0, 0);
  now(): number {
    return this.t;
  }
  advance(ms: number): void {
    this.t += ms;
  }
}

class Emitter<A extends unknown[]> {
  listeners: ((...args: A) => unknown)[] = [];
  addListener(listener: (...args: A) => unknown): void {
    this.listeners.push(listener);
  }
  emit(...args: A): unknown[] {
    return this.listeners.map((l) => l(...args));
  }
}

interface FakeWindow {
  id: number;
  type: string;
  hidden: boolean; // e.g. a private window the extension cannot see
  state: string; // "normal" | "minimized"
}
interface FakeTab {
  id: number;
  windowId: number;
  active: boolean;
  url: string;
  title: string; // present in the browser's tab objects on purpose: must never leak
}

/**
 * In-memory model of a browser: windows, tabs, focus, storage.local, alarms and
 * the WebExtension events, with the same event semantics the extension relies on.
 * `disk` survives "restarts" (pass the same object to a new FakeBrowser).
 */
export class FakeBrowser {
  windows = new Map<number, FakeWindow>();
  tabs = new Map<number, FakeTab>();
  focusedWindowId = -1;
  private nextId = 1;
  alarms = new Set<string>();

  e = {
    focusChanged: new Emitter<[number]>(),
    windowRemoved: new Emitter<[number]>(),
    activated: new Emitter<[{ tabId: number; windowId: number }]>(),
    updated: new Emitter<[number, { url?: string; status?: string }, TabInfo]>(),
    tabRemoved: new Emitter<[number, { windowId: number; isWindowClosing: boolean }]>(),
    replaced: new Emitter<[number, number]>(),
    detached: new Emitter<[number, { oldWindowId: number }]>(),
    attached: new Emitter<[number, { newWindowId: number }]>(),
    alarm: new Emitter<[{ name: string }]>(),
    startup: new Emitter<[]>(),
    installed: new Emitter<[]>(),
    message: new Emitter<[unknown, unknown, (r: unknown) => void]>(),
    actionClicked: new Emitter<[]>(),
  };

  /** storage.session: cleared when the browser quits, kept across worker restarts. */
  sessionDisk: Record<string, unknown> = {};

  // ---- failure injection for storage-policy tests ----
  failWrites: string | null = null; // storage.local.set throws this message
  failRemoves: string | null = null;
  failReads: string | null = null;
  quotaBytes: number | undefined; // storage.local.set throws QUOTA_BYTES when the total would exceed it
  reportBytesInUse = true; // false: like Firefox < 131 (no getBytesInUse)
  badge = { text: "", title: "", color: "" };
  optionsOpened = 0;

  private sizeOf(data: Record<string, unknown>): number {
    return Object.entries(data).reduce((n, [k, v]) => n + k.length + JSON.stringify(v).length, 0);
  }

  constructor(public disk: Record<string, unknown> = {}) {}

  api: ExtensionApi = {
    windows: {
      getAll: async (): Promise<WindowInfo[]> =>
        [...this.windows.values()]
          .filter((w) => !w.hidden)
          .map((w) => ({ id: w.id, type: w.type, state: w.state, focused: w.id === this.focusedWindowId })),
      onFocusChanged: this.e.focusChanged,
      onRemoved: this.e.windowRemoved,
    },
    tabs: {
      query: async ({ active, windowId }): Promise<TabInfo[]> =>
        [...this.tabs.values()]
          .filter((t) => t.windowId === windowId && t.active === active)
          .map((t) => ({ ...t })), // includes `title` like a real tab object
      onActivated: this.e.activated,
      onUpdated: this.e.updated,
      onRemoved: this.e.tabRemoved,
      onReplaced: this.e.replaced,
      onDetached: this.e.detached,
      onAttached: this.e.attached,
    },
    storage: {
      local: {
        get: async (keys) => {
          if (this.failReads) throw new Error(this.failReads);
          if (keys === undefined || keys === null) return structuredClone(this.disk);
          const list = Array.isArray(keys) ? keys : [keys];
          const out: Record<string, unknown> = {};
          for (const k of list) if (k in this.disk) out[k] = structuredClone(this.disk[k]);
          return out;
        },
        set: async (items) => {
          if (this.failWrites) throw new Error(this.failWrites);
          const next = { ...this.disk };
          for (const [k, v] of Object.entries(items)) next[k] = JSON.parse(JSON.stringify(v ?? null)); // JSON only
          if (this.quotaBytes !== undefined && this.sizeOf(next) > this.quotaBytes) {
            throw new Error("QUOTA_BYTES quota exceeded"); // atomic: nothing is written
          }
          this.disk = next;
        },
        remove: async (keys) => {
          if (this.failRemoves) throw new Error(this.failRemoves);
          for (const k of Array.isArray(keys) ? keys : [keys]) delete this.disk[k];
        },
        getBytesInUse: async () => this.sizeOf(this.disk),
      },
    },
    // session area is added below (needs `this`)
    alarms: {
      get: async (name) => (this.alarms.has(name) ? { name } : undefined),
      create: (name) => {
        this.alarms.add(name);
      },
      onAlarm: this.e.alarm,
    },
    runtime: {
      onStartup: this.e.startup,
      onInstalled: this.e.installed,
      onMessage: this.e.message,
      sendMessage: (message) =>
        new Promise((resolve) => {
          this.e.message.emit(message, {}, resolve);
        }),
      getURL: (path) => `chrome-extension://fake-extension-id${path}`,
      openOptionsPage: async () => {
        this.optionsOpened += 1;
      },
    },
    action: {
      setBadgeText: ({ text }) => {
        this.badge.text = text;
      },
      setBadgeBackgroundColor: ({ color }) => {
        this.badge.color = color;
      },
      setTitle: ({ title }) => {
        this.badge.title = title;
      },
      onClicked: this.e.actionClicked,
    },
  };

  constructorDone = ((): true => {
    Object.defineProperty(this.api.storage.local, "QUOTA_BYTES", { get: () => this.quotaBytes });
    if (!this.reportBytesInUse) delete (this.api.storage.local as { getBytesInUse?: unknown }).getBytesInUse;
    this.api.storage.session = {
      get: async (keys) => {
        if (keys === undefined || keys === null) return structuredClone(this.sessionDisk);
        const list = Array.isArray(keys) ? keys : [keys];
        const out: Record<string, unknown> = {};
        for (const k of list) if (k in this.sessionDisk) out[k] = this.sessionDisk[k];
        return out;
      },
      set: async (items) => {
        Object.assign(this.sessionDisk, JSON.parse(JSON.stringify(items)));
      },
    };
    return true;
  })();

  // ---- user / browser actions (mutate state first, then emit like a real browser) ----

  openWindow(url: string, options: { focus?: boolean; type?: string; hidden?: boolean } = {}): { windowId: number; tabId: number } {
    const windowId = this.nextId++;
    this.windows.set(windowId, { id: windowId, type: options.type ?? "normal", hidden: options.hidden ?? false, state: "normal" });
    const tabId = this.addTab(windowId, url, true);
    if (options.focus ?? true) this.focusWindow(windowId);
    return { windowId, tabId };
  }

  private addTab(windowId: number, url: string, active: boolean): number {
    const id = this.nextId++;
    if (active) for (const t of this.tabs.values()) if (t.windowId === windowId) t.active = false;
    this.tabs.set(id, { id, windowId, active, url, title: `SECRET TITLE of ${url}` });
    return id;
  }

  openTab(windowId: number, url: string, options: { activate?: boolean } = {}): number {
    const activate = options.activate ?? true;
    const id = this.addTab(windowId, url, activate);
    if (activate) this.e.activated.emit({ tabId: id, windowId });
    return id;
  }

  activateTab(tabId: number): void {
    const tab = this.tabs.get(tabId);
    if (!tab) throw new Error("no such tab");
    for (const t of this.tabs.values()) if (t.windowId === tab.windowId) t.active = t.id === tabId;
    this.e.activated.emit({ tabId, windowId: tab.windowId });
  }

  navigate(tabId: number, url: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) throw new Error("no such tab");
    tab.url = url;
    tab.title = `SECRET TITLE of ${url}`;
    this.e.updated.emit(tabId, { url }, { ...tab });
  }

  closeTab(tabId: number): void {
    const tab = this.tabs.get(tabId);
    if (!tab) throw new Error("no such tab");
    this.tabs.delete(tabId);
    this.e.tabRemoved.emit(tabId, { windowId: tab.windowId, isWindowClosing: false });
    if (tab.active) {
      const next = [...this.tabs.values()].filter((t) => t.windowId === tab.windowId).pop();
      if (next) this.activateTab(next.id); // the browser activates a neighbour
    }
  }

  focusWindow(windowId: number, options: { flicker?: boolean } = {}): void {
    if (options.flicker) this.e.focusChanged.emit(-1); // some platforms emit NONE in between
    this.focusedWindowId = windowId;
    this.e.focusChanged.emit(windowId);
  }

  /** Focus moves to another application but the browser fires NO event (observed on Chromium/Linux). */
  blurSilently(): void {
    this.focusedWindowId = -1;
  }

  /** Focus returns to a window without an event. */
  focusSilently(windowId: number): void {
    this.focusedWindowId = windowId;
  }

  /**
   * Minimize a window. `firefoxQuirk` reproduces what a real Firefox 162 does (verified): the
   * minimized window keeps focused=true and NO event fires. Otherwise (Chromium-like) focus is lost
   * and onFocusChanged(-1) fires.
   */
  minimizeWindow(windowId: number, options: { firefoxQuirk?: boolean } = {}): void {
    const w = this.windows.get(windowId);
    if (!w) throw new Error("no such window");
    w.state = "minimized";
    if (!options.firefoxQuirk && this.focusedWindowId === windowId) {
      this.focusedWindowId = -1;
      this.e.focusChanged.emit(-1);
    }
  }

  restoreWindow(windowId: number): void {
    const w = this.windows.get(windowId);
    if (!w) throw new Error("no such window");
    w.state = "normal";
    this.focusWindow(windowId);
  }

  /** The user switches to another application. */
  blur(): void {
    this.focusedWindowId = -1;
    this.e.focusChanged.emit(-1);
  }

  closeWindow(windowId: number, options: { refocus?: number } = {}): void {
    for (const t of [...this.tabs.values()].filter((x) => x.windowId === windowId)) {
      this.tabs.delete(t.id);
      this.e.tabRemoved.emit(t.id, { windowId, isWindowClosing: true });
    }
    this.windows.delete(windowId);
    const wasFocused = this.focusedWindowId === windowId;
    this.e.windowRemoved.emit(windowId);
    if (wasFocused) {
      if (options.refocus !== undefined) this.focusWindow(options.refocus);
      else this.blur();
    }
  }

  /** Browser quit: all windows and tabs are gone, storage.local persists. */
  quit(): FakeBrowser {
    return new FakeBrowser(this.disk);
  }

  fireAlarm(name: string): Promise<unknown> {
    return Promise.all(this.e.alarm.emit({ name }));
  }
}

export function collectingSink(): { lines: string[]; sink: LogSink } {
  const lines: string[] = [];
  const push = (line: string): void => {
    lines.push(line);
  };
  return { lines, sink: { info: push, warn: push, error: push } };
}
