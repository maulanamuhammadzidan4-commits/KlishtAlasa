/** Shared types. The event shape is exactly the API contract (docs/API.md). */

/** One completed foreground interval. No URL, title, category or duration: by contract. */
export interface ActivityEventPayload {
  event_id: string;
  browser: string;
  domain: string;
  started_at: string; // ISO-8601 UTC, e.g. 2026-12-16T09:00:00.000Z
  ended_at: string;
}

export interface Clock {
  now(): number; // epoch milliseconds
}

/** Minimal async key-value store (maps onto browser.storage.local). Values must be JSON. */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  /** Writes all entries in ONE operation (atomic in browser.storage.local). */
  setMany(entries: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
  getAll(): Promise<Record<string, unknown>>;
}

export interface Settings {
  apiBaseUrl: string;
  token: string;
}
