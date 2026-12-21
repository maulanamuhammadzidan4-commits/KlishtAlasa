/**
 * Integration tests against the REAL backend (no mocks): real HTTP, real
 * authentication/Origin/Host checks, real validation, real SQLite + Alembic.
 * Skipped (visibly) only if the backend's Python environment is missing.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TICK_ALARM } from "../../src/app";
import { domainFromUrl } from "../../src/core/domain";
import { STATE_KEY, type DeliveryState } from "../../src/core/delivery";
import { backendAvailable, startBackend, type Backend } from "./backend";
import { makeEvent, seed, setup } from "../helpers/harness";

const CHROME_ORIGIN = "chrome-extension://kgjnenfjlkaacpcdhfchlhmimmllknin";
const FIREFOX_ORIGIN = "moz-extension://5a9f3c1e-0000-4000-8000-123456789abc";
const TOKEN = "int-test-token-0123456789-abcdefghijklmnopqrstuvwxyz";
const WRONG_TOKEN = "wrong-token-0123456789-abcdefghijklmnopqrstuvwxyz-xx";

const available = backendAvailable();
if (!available) console.warn("[integration] backend python environment not found: integration tests SKIPPED");

/** Real network fetch that also sets the Origin header a browser would add. */
const withOrigin = (origin: string | null): typeof fetch => (input, init) => {
  const headers = new Headers(init?.headers);
  if (origin) headers.set("Origin", origin);
  return fetch(input, { ...init, headers });
};

interface Activity {
  id: string; event_id: string; source: string; browser: string; domain: string;
  started_at: string; ended_at: string; duration_seconds: number;
  category: string; classification_source: string; created_at: string;
}

describe.skipIf(!available)("integration with the real backend", () => {
  let backend: Backend;
  let unconfigured: Backend;

  beforeAll(async () => {
    backend = await startBackend({
      KLISHTALASA_EXTENSION_TOKEN: TOKEN,
      KLISHTALASA_EXTENSION_ALLOWED_ORIGINS: JSON.stringify([CHROME_ORIGIN, FIREFOX_ORIGIN]),
    });
    unconfigured = await startBackend({
      // Override any local .env value so this process genuinely has no token.
      KLISHTALASA_EXTENSION_TOKEN: "",
    }); // no token: ingestion must be disabled
  });
  afterAll(async () => {
    await backend?.stop();
    await unconfigured?.stop();
  });

  const list = async (b: Backend = backend, query = ""): Promise<{ data: Activity[]; meta: { total: number } }> =>
    (await fetch(`${b.baseUrl}/activities?limit=100${query}`)).json() as never;
  const client = (origin: string | null = CHROME_ORIGIN, extra: Parameters<typeof setup>[0] = {}) =>
    setup({ fetchFn: withOrigin(origin), apiBase: backend.baseUrl, token: TOKEN, ...extra });
  const state = (t: ReturnType<typeof setup>) => t.browser.disk[STATE_KEY] as DeliveryState;

  it("end-to-end: simulated browsing -> extension -> real backend -> activities (rule classification, server-computed duration)", async () => {
    const t = client();
    const { tabId } = t.browser.openWindow("https://www.khanacademy.org/math/algebra?lesson=3#intro");
    await t.wait(90_000);
    t.browser.navigate(tabId, "https://arxiv.org/abs/2401.00001");
    await t.wait(60_000);
    t.browser.navigate(tabId, "https://some-unlisted-site.example.net/private/path?token=zzz");
    await t.wait(30_000);
    t.browser.blur();
    await t.settle();
    await t.browser.fireAlarm(TICK_ALARM); // heartbeat + delivery

    expect(state(t).lastResult).toBe("ok");
    expect(t.pending()).toHaveLength(0); // removed only after the real server confirmed
    const all = (await list()).data.filter((a) => a.browser === "chrome");
    const byDomain = Object.fromEntries(all.map((a) => [a.domain, a]));

    expect(byDomain["www.khanacademy.org"]).toMatchObject({ category: "learning", classification_source: "rule", duration_seconds: 90, source: "browser" });
    expect(byDomain["arxiv.org"]).toMatchObject({ category: "research", classification_source: "rule", duration_seconds: 60 });
    expect(byDomain["some-unlisted-site.example.net"]).toMatchObject({ category: "unclassified", classification_source: "unknown", duration_seconds: 30 });
    // the stored record never contains URL material
    const stored = JSON.stringify(all);
    for (const part of ["lesson=3", "intro", "algebra", "abs/2401", "private", "token=zzz", "http"]) {
      expect(stored, part).not.toContain(part);
    }
    expect(Object.keys(all[0]!).sort()).toEqual(
      ["browser", "category", "classification_source", "created_at", "domain", "duration_seconds", "ended_at", "event_id", "id", "source", "started_at"].sort(),
    );
  });

  it("13-15. classification is done by the backend rules: matches, unknown domains, and look-alike domains", async () => {
    const t = client();
    const domains = {
      "khanacademy.org": "learning",
      "sub.khanacademy.org": "learning", // subdomain of a rule
      "notkhanacademy.org": "unclassified", // look-alike (suffix without dot boundary)
      "khanacademy.org.evil.example": "unclassified", // rule name as a prefix
      "arxiv.org.attacker.example": "unclassified",
      "xkhanacademy.org": "unclassified",
      "mail.google.com": "communication",
      "google.com": "unclassified", // only mail.google.com has a rule
      "never-heard-of-it.example.com": "unclassified",
    } as const;
    seed(t.browser, Object.keys(domains).map((d, i) => makeEvent(100 + i, { domain: d })));
    await t.app.delivery.flush();
    expect(state(t).lastResult).toBe("ok");

    const rows = (await list()).data;
    for (const [domain, expected] of Object.entries(domains)) {
      const row = rows.find((r) => r.domain === domain);
      expect(row, domain).toBeDefined();
      expect(row!.category, domain).toBe(expected);
    }
    // the classification_source reported for unclassified rows is not "user"
    expect(rows.filter((r) => r.category === "unclassified").every((r) => r.classification_source !== "user")).toBe(true);
  });

  it("a manual correction made in the frontend survives re-delivery of the same (old) event", async () => {
    const t = client();
    const event = makeEvent(200, { domain: "coursera.org" });
    seed(t.browser, [event]);
    await t.app.delivery.flush();
    let row = (await list()).data.find((r) => r.event_id === event.event_id)!;
    expect([row.category, row.classification_source]).toEqual(["learning", expect.not.stringMatching(/^user$/)]);

    const patched = await fetch(`${backend.baseUrl}/activities/${row.id}/classification`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ category: "entertainment" }),
    });
    expect(patched.status).toBe(200);

    seed(t.browser, [event]); // the extension re-sends the same old event
    const again = await t.app.delivery.flush();
    expect(again.result).toBe("ok");
    const body = JSON.parse(String(t.requests.at(-1)!.init.body)) as { events: unknown[] };
    expect(body.events).toHaveLength(1);

    row = (await list()).data.find((r) => r.event_id === event.event_id)!;
    expect([row.category, row.classification_source]).toEqual(["entertainment", "override"]); // not overwritten (a manual correction is a domain override since backend v0.4)
    expect((await list()).data.filter((r) => r.event_id === event.event_id)).toHaveLength(1); // not duplicated
  });

  it("16/19. batches of 100 and idempotent re-delivery against the real server", async () => {
    const t = client(FIREFOX_ORIGIN, { browserName: "firefox" });
    const before = (await list(backend, "&limit=1")).meta.total;
    const events = Array.from({ length: 250 }, (_, i) => makeEvent(1000 + i, { browser: "firefox" }));
    seed(t.browser, events);
    expect((await t.app.delivery.flush()).sent).toBe(250);
    expect(t.requests.map((r) => r.body.events.length)).toEqual([100, 100, 50]);
    expect((await list(backend, "&limit=1")).meta.total).toBe(before + 250);

    seed(t.browser, events.slice(0, 40)); // duplicate delivery
    const r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "ok", sent: 40 });
    expect((await list(backend, "&limit=1")).meta.total).toBe(before + 250); // no double counting
    expect(t.pending()).toHaveLength(0);
  });

  it("26. both extension origins are accepted; wrong or unlisted ones are rejected without data loss", async () => {
    for (const origin of [CHROME_ORIGIN, FIREFOX_ORIGIN, null]) {
      const t = client(origin);
      seed(t.browser, [makeEvent(300)]);
      expect((await t.app.delivery.flush()).result, String(origin)).toBe("ok");
    }
    const bad = client("moz-extension://00000000-aaaa-4000-8000-000000000000");
    seed(bad.browser, [makeEvent(301)]);
    const r = await bad.app.delivery.flush();
    expect(r).toMatchObject({ result: "auth", sent: 0, remaining: 1 });
    expect(state(bad).lastStatus).toBe(403);
    expect(bad.pending()).toHaveLength(1);
  });

  it("27. wrong token -> 401 -> data kept, backoff, no log leak; right token afterwards delivers", async () => {
    const t = client(CHROME_ORIGIN, { token: WRONG_TOKEN });
    seed(t.browser, [makeEvent(310), makeEvent(311)]);
    const r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "auth", remaining: 2 });
    expect(state(t).lastStatus).toBe(401);
    expect(t.lines.join("\n")).not.toContain(WRONG_TOKEN);
    expect(backend.logs()).not.toContain(WRONG_TOKEN); // the backend does not log it either
    expect(backend.logs()).not.toContain(TOKEN);

    t.browser.disk.settings = { apiBaseUrl: backend.baseUrl, token: TOKEN }; // user fixes the token
    const reply = (await t.browser.api.runtime.sendMessage({ type: "settings-changed" })) as { report: { result: string; sent: number } };
    expect(reply.report).toMatchObject({ result: "ok", sent: 2 });
  });

  it("backend without a configured token answers 503: events are kept and retried later", async () => {
    const t = setup({ fetchFn: withOrigin(CHROME_ORIGIN), apiBase: unconfigured.baseUrl, token: TOKEN });
    seed(t.browser, [makeEvent(320)]);
    const r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "server", sent: 0, remaining: 1 });
    expect(state(t).lastStatus).toBe(503);
    expect((await list(unconfigured)).meta.total).toBe(0);
  });

  it("17. backend not running: ECONNREFUSED is a retryable network failure, nothing is lost", async () => {
    const dead = await startBackend({ KLISHTALASA_EXTENSION_TOKEN: TOKEN });
    const deadUrl = dead.baseUrl;
    await dead.stop();
    const t = setup({ fetchFn: withOrigin(null), apiBase: deadUrl, token: TOKEN });
    seed(t.browser, [makeEvent(330)]);
    const r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "network", sent: 0, remaining: 1 });
    expect(state(t).failures).toBe(1);
  });

  it("21/22. the real API rejects invalid events (422), which proves the client-side validation matters", async () => {
    const post = (events: unknown[]) =>
      fetch(`${backend.baseUrl}/extension/activity-events`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}`, Origin: CHROME_ORIGIN },
        body: JSON.stringify({ events }),
      });
    const good = makeEvent(340);
    expect((await post([{ ...good, ended_at: good.started_at }])).status).toBe(422); // end == start
    expect((await post([{ ...good, category: "learning" }])).status).toBe(422); // contract has no category field
    expect((await post([{ ...good, url: "https://example.org/x" }])).status).toBe(422); // no URL field either
    expect((await post([{ ...good, domain: "localhost" }])).status).toBe(422);
    expect((await post([{ ...good, ended_at: "2026-12-18T08:30:00.000Z" }])).status).toBe(422); // > 24 h
    expect((await post([good])).status).toBe(200);
    expect((await post([{ ...good, domain: "different.example.org" }])).status).toBe(409); // same id, other payload
  });

  it("everything the extension considers a valid domain is accepted by the backend (normalization parity)", async () => {
    const urls = [
      "https://Example.COM/a?b#c", "https://www.example.com/", "https://a.b.c.example.co.uk/", "https://日本語.jp/",
      "https://münchen.example.de/", "https://example.com./", "https://user:pw@host.example.org:8443/x",
      `https://${"a".repeat(63)}.example.com/`, "https://xn--wgv71a119e.jp/", "https://1password.com/", "https://a-b.c-d.io/",
    ];
    const domains = [...new Set(urls.map(domainFromUrl))].filter((d): d is string => d !== null);
    expect(domains.length).toBe(new Set(urls.map(domainFromUrl)).size); // none rejected locally
    const t = client();
    seed(t.browser, domains.map((d, i) => makeEvent(400 + i, { domain: d })));
    const r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "ok", sent: domains.length, quarantined: 0 });
  });
});
