import type { SessionMarker } from "../core/tracker";
import type { ExtensionApi } from "./api";

const KEY = "klishtalasa.browser-session";

/**
 * Detects a fresh browser session (browser restart or extension reload):
 * storage.session is wiped then but survives a stopped/restarted service worker.
 * Returns true exactly once per browser session.
 */
export function createSessionMarker(api: ExtensionApi): SessionMarker {
  return {
    async claim(): Promise<boolean> {
      const area = api.storage.session;
      if (!area) return false;
      const existing = await area.get(KEY);
      if (existing[KEY] === true) return false;
      await area.set({ [KEY]: true });
      return true;
    },
  };
}
