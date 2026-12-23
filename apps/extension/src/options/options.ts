import { getExtensionApi } from "../browser/api";
import { createLocalStore } from "../browser/storage";
import {
  DEFAULT_API_BASE_URL,
  SETTINGS_KEY,
  isValidToken,
  normalizeApiBaseUrl,
} from "../core/config";
import { STATE_KEY, type DeliveryState } from "../core/delivery";
import { countPending } from "../core/queue";
import type { HealthReport } from "../core/health";
import type { Settings } from "../core/types";

declare const __BROWSER_TARGET__: string;

const api = getExtensionApi();
const store = createLocalStore(api);
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const say = (text: string): void => {
  $("message").textContent = text;
};

async function render(): Promise<void> {
  const stored = await store.get<Partial<Settings>>(SETTINGS_KEY);
  $<HTMLInputElement>("apiBaseUrl").value = stored?.apiBaseUrl ?? DEFAULT_API_BASE_URL;
  $("tokenHint").textContent = stored?.token
    ? "A token is saved. Leave the field empty to keep it."
    : "No token saved yet.";
  $("origin").textContent = new URL(api.runtime.getURL("/")).origin;

  const state = await store.get<DeliveryState>(STATE_KEY);
  const counts = await countPending(store);
  const fmt = (ms: number | null | undefined): string =>
    ms ? new Date(ms).toLocaleString() : "never";
  const rows: [string, string][] = [
    ["Browser build", __BROWSER_TARGET__],
    ["Pending events", String(counts.pending)],
    ["Quarantined events", String(counts.dead)],
    ["Last result", state ? `${state.lastResult}${state.lastStatus ? ` (HTTP ${state.lastStatus})` : ""}` : "no attempt yet"],
    ["Last attempt", fmt(state?.lastAttemptAt)],
    ["Last success", fmt(state?.lastSuccessAt)],
    ["Next retry", state && state.nextAttemptAt > Date.now() ? fmt(state.nextAttemptAt) : "-"],
  ];
  const dl = $("status");
  dl.replaceChildren();
  for (const [name, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = name;
    const dd = document.createElement("dd");
    dd.textContent = value;
    dl.append(dt, dd);
  }
}

const bytes = (n: number | null): string =>
  n === null ? "not reported by this browser" : `${(n / 1024).toFixed(0)} KB`;

/** Ask the live background page (its in-memory state matters when storage writes fail). */
async function renderHealth(): Promise<void> {
  const reply = (await api.runtime.sendMessage({ type: "get-health" }).catch(() => null)) as
    | { ok: boolean; health?: HealthReport }
    | null;
  const level = $("healthLevel");
  const issues = $("healthIssues");
  const dl = $("health");
  issues.replaceChildren();
  dl.replaceChildren();
  const health = reply?.ok ? reply.health : undefined;
  if (!health) {
    level.className = "warning";
    level.textContent = "Health unknown: the background page did not answer.";
    return;
  }
  level.className = health.level;
  level.textContent = health.level === "ok" ? "OK" : health.level === "warning" ? "Warning" : "PROBLEM";
  for (const text of health.issues) {
    const li = document.createElement("li");
    li.textContent = text;
    issues.append(li);
  }
  const rows: [string, string][] = [
    ["Policy cache", health.policy?.synced ? "synchronized" : "not synchronized"],
    ["Policy sync status", health.policy?.cacheWriteFailed
      ? "CACHE WRITE FAILED — backend rules are active in memory"
      : health.policy?.stale
        ? "STALE — last cache is still enforced"
        : "current"],
    ["Last successful policy sync", health.policy?.lastSyncAtMs ? new Date(health.policy.lastSyncAtMs).toISOString() : "never"],
    ["Active policies in cache", String(health.policy?.activePolicies ?? 0)],
    ["Events waiting for delivery", health.pendingEvents === null ? "unknown" : String(health.pendingEvents)],
    ["Events held in memory only", String(health.tracker.unpersistedEvents)],
    ["Tracking paused", health.tracker.paused ? "YES" : "no"],
    ["Rejected events kept locally", health.deadEvents === null ? "unknown" : String(health.deadEvents)],
    ["Browser storage used", bytes(health.bytesInUse)],
    ["Browser storage quota", bytes(health.quotaBytes)],
  ];
  for (const [name, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = name;
    const dd = document.createElement("dd");
    dd.textContent = value;
    dl.append(dt, dd);
  }
}

$("save").addEventListener("click", async () => {
  const apiBaseUrl = normalizeApiBaseUrl($<HTMLInputElement>("apiBaseUrl").value);
  if (apiBaseUrl === null) return say("API URL must be http(s) on 127.0.0.1 or localhost, without query or credentials.");
  const stored = await store.get<Partial<Settings>>(SETTINGS_KEY);
  const typed = $<HTMLInputElement>("token").value.trim();
  const token = typed || stored?.token || "";
  if (!isValidToken(token)) return say("Token must be at least 32 printable characters without spaces.");
  await store.setMany({ [SETTINGS_KEY]: { apiBaseUrl, token } satisfies Settings });
  $<HTMLInputElement>("token").value = "";
  await api.runtime.sendMessage({ type: "settings-changed" }).catch(() => undefined);
  say("Saved.");
  await render();
});

$("flush").addEventListener("click", async () => {
  const reply = (await api.runtime.sendMessage({ type: "flush-now" }).catch(() => null)) as
    | { ok: boolean; report?: { result: string; sent: number } }
    | null;
  say(reply?.ok ? `Result: ${reply.report?.result}, sent: ${reply.report?.sent}` : "Background not reachable.");
  await render();
  await renderHealth();
});

void render();
void renderHealth();
