import type { ForegroundSource } from "../core/tracker";
import type { ExtensionApi } from "./api";

/**
 * Ground truth for "what is in the foreground": the active tab of the
 * currently FOCUSED normal/popup browser window. Returns null when no browser
 * window has OS focus (blur), when a non-page window (devtools) is focused, or
 * when the focused window is not visible to the extension (private windows).
 * Only the URL string is returned, to be reduced to a hostname by the caller.
 */
export function createForegroundSource(api: ExtensionApi): ForegroundSource {
  return {
    async getForegroundUrl(): Promise<string | null> {
      const windows = await api.windows.getAll();
      const focused = windows.find((w) => w.focused);
      if (!focused || focused.id === undefined) return null;
      if (focused.type !== undefined && focused.type !== "normal" && focused.type !== "popup") {
        return null;
      }
      const tabs = await api.tabs.query({ active: true, windowId: focused.id });
      return tabs[0]?.url ?? null;
    },
  };
}
