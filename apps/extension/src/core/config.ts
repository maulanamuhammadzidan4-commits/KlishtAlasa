import type { KeyValueStore, Settings } from "./types";

export const DEFAULT_API_BASE_URL = "http://127.0.0.1:8000/api/v1";
export const SETTINGS_KEY = "settings";
export const MIN_TOKEN_LENGTH = 32; // matches the backend requirement

/** The token is only ever sent to loopback hosts (also what the manifest permits). */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost"]);

/** Validate the backend URL. Returns the normalized base URL (no trailing slash) or null. */
export function normalizeApiBaseUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (!LOOPBACK_HOSTS.has(url.hostname)) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/** Header-safe token check: printable ASCII, no whitespace, at least 32 chars. */
export function isValidToken(token: string): boolean {
  return token.length >= MIN_TOKEN_LENGTH && /^[\x21-\x7e]+$/.test(token);
}

export async function loadSettings(store: KeyValueStore): Promise<Settings | null> {
  const stored = await store.get<Partial<Settings>>(SETTINGS_KEY);
  if (!stored || typeof stored.token !== "string" || typeof stored.apiBaseUrl !== "string") {
    return null;
  }
  const apiBaseUrl = normalizeApiBaseUrl(stored.apiBaseUrl);
  if (apiBaseUrl === null || !isValidToken(stored.token)) return null;
  return { apiBaseUrl, token: stored.token };
}

export async function saveSettings(store: KeyValueStore, settings: Settings): Promise<void> {
  await store.setMany({ [SETTINGS_KEY]: settings });
}
