import type { HealthLevel } from "../core/health";
import type { ExtensionApi } from "./api";

export interface Badge {
  show(level: HealthLevel, title: string): void;
}

const DEFAULT_TITLE = "KlishtAlasa Activity Monitor";
const COLORS: Record<HealthLevel, string> = { ok: "#2e7d32", warning: "#b26a00", error: "#b00020" };

/** Toolbar badge so a storage problem is visible without opening the options page. */
export function createBadge(api: ExtensionApi): Badge {
  const action = api.action;
  let lastKey = "";
  return {
    show(level, title) {
      if (!action) return;
      const key = `${level}|${title}`;
      if (key === lastKey) return;
      lastKey = key;
      const swallow = (result: unknown): void => {
        if (result && typeof (result as Promise<unknown>).catch === "function") {
          (result as Promise<unknown>).catch(() => undefined);
        }
      };
      try {
        swallow(action.setBadgeText({ text: level === "ok" ? "" : "!" }));
        swallow(action.setBadgeBackgroundColor({ color: COLORS[level] }));
        swallow(action.setTitle({ title: level === "ok" ? DEFAULT_TITLE : `${DEFAULT_TITLE}: ${title}` }));
      } catch {
        /* badge is best effort */
      }
    },
  };
}
