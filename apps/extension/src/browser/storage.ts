import type { KeyValueStore } from "../core/types";
import type { ExtensionApi } from "./api";

/** storage.local only (never storage.sync: the token and activity must not leave this device). */
export function createLocalStore(api: ExtensionApi): KeyValueStore {
  const area = api.storage.local;
  return {
    async get<T>(key: string): Promise<T | undefined> {
      const result = await area.get(key);
      return result[key] as T | undefined;
    },
    async setMany(entries) {
      await area.set(entries);
    },
    async remove(keys) {
      if (keys.length > 0) await area.remove(keys);
    },
    async getAll() {
      return area.get(null);
    },
  };
}
