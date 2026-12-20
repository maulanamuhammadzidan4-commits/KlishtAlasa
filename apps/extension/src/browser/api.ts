/**
 * The small subset of the WebExtension API this extension uses. Chrome and
 * Firefox both expose it (Chrome as `chrome.*`, Firefox as `browser.*`), both
 * promise-based in Manifest V3.
 */

export interface ExtEvent<F extends (...args: never[]) => unknown> {
  addListener(listener: F): void;
}

export interface WindowInfo {
  id?: number;
  focused: boolean;
  type?: string;
  /** "minimized" matters: Firefox keeps reporting focused=true for a minimized window, with no event. */
  state?: string;
}

export interface TabInfo {
  id?: number;
  windowId: number;
  active: boolean;
  url?: string; // read only to derive the hostname; never stored or sent
}

export interface AlarmInfo {
  name: string;
}

export interface ExtensionApi {
  windows: {
    getAll(): Promise<WindowInfo[]>;
    onFocusChanged: ExtEvent<(windowId: number) => void>;
    onRemoved: ExtEvent<(windowId: number) => void>;
  };
  tabs: {
    query(query: { active: boolean; windowId: number }): Promise<TabInfo[]>;
    onActivated: ExtEvent<(info: { tabId: number; windowId: number }) => void>;
    onUpdated: ExtEvent<
      (tabId: number, change: { url?: string; status?: string }, tab: TabInfo) => void
    >;
    onRemoved: ExtEvent<(tabId: number, info: { windowId: number; isWindowClosing: boolean }) => void>;
    onReplaced: ExtEvent<(addedTabId: number, removedTabId: number) => void>;
    onDetached: ExtEvent<(tabId: number, info: { oldWindowId: number }) => void>;
    onAttached: ExtEvent<(tabId: number, info: { newWindowId: number }) => void>;
  };
  storage: {
    local: {
      get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
      /** Not available everywhere (Firefox < 131). */
      getBytesInUse?(keys: string | string[] | null): Promise<number>;
      /** Chrome exposes the quota; Firefox does not. */
      QUOTA_BYTES?: number;
    };
    /** Cleared whenever the browser restarts or the extension is reloaded; survives worker restarts. */
    session?: {
      get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
    };
  };
  alarms: {
    get(name: string): Promise<AlarmInfo | undefined>;
    create(name: string, info: { periodInMinutes: number; delayInMinutes?: number }): void;
    onAlarm: ExtEvent<(alarm: AlarmInfo) => unknown>;
  };
  runtime: {
    onStartup: ExtEvent<() => void>;
    onInstalled: ExtEvent<() => void>;
    onMessage: ExtEvent<
      (message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => boolean | void
    >;
    sendMessage(message: unknown): Promise<unknown>;
    getURL(path: string): string;
    openOptionsPage?(): Promise<void>;
  };
  action?: {
    setBadgeText(details: { text: string }): unknown;
    setBadgeBackgroundColor(details: { color: string }): unknown;
    setTitle(details: { title: string }): unknown;
    onClicked: ExtEvent<() => void>;
  };
}

/** Firefox exposes `browser`, Chrome `chrome`; both are promise-based for these calls in MV3. */
export function getExtensionApi(): ExtensionApi {
  const g = globalThis as unknown as { browser?: ExtensionApi; chrome?: ExtensionApi };
  const api = g.browser ?? g.chrome;
  if (!api) throw new Error("WebExtension API not available");
  return api;
}
