import { describe, expect, it } from "vitest";
import { TICK_ALARM } from "../../src/app";
import { SETTINGS_KEY } from "../../src/core/config";
import { redact } from "../../src/core/log";
import { API, TOKEN, confirmAll, json, makeEvent, seed, setup } from "../helpers/harness";

const SENSITIVE_URL = "https://alice:hunter2@secret.example.org:8443/private/diary/entry-42?token=abc123&q=my+password#section-9";
const SENSITIVE_PARTS = [
  "alice", "hunter2", "8443", "private", "diary", "entry-42", "token=abc123", "abc123",
  "my+password", "section-9", "https", "http://", "/", "?", "#", "SECRET TITLE",
];

async function browseAndDeliver() {
  const t = setup();
  const { tabId } = t.browser.openWindow(SENSITIVE_URL);
  await t.wait(30_000);
  t.browser.navigate(tabId, "https://other.example.net/search?q=medical+condition#frag");
  await t.wait(20_000);
  t.browser.blur();
  await t.settle();
  await t.browser.fireAlarm(TICK_ALARM); // deliver
  return t;
}

describe("privacy", () => {
  it("23. payloads contain exactly the five contract fields and no URL parts", async () => {
    const t = await browseAndDeliver();
    const events = t.requests.flatMap((r) => r.body.events);
    expect(events.map((e) => e.domain).sort()).toEqual(["other.example.net", "secret.example.org"]);
    for (const request of t.requests) {
      expect(Object.keys(request.body)).toEqual(["events"]);
      for (const event of request.body.events) {
        expect(Object.keys(event).sort()).toEqual(["browser", "domain", "ended_at", "event_id", "started_at"]);
        expect(event.domain).toMatch(/^[a-z0-9.-]+$/); // hostname only
      }
    }
    const wire = String(t.requests[0]!.init.body);
    for (const part of ["alice", "hunter2", "8443", "private", "diary", "token=abc123", "section-9", "medical", "frag", "http"]) {
      expect(wire, part).not.toContain(part);
    }
  });

  it("24. page titles and content never reach the payload OR local storage", async () => {
    const t = await browseAndDeliver();
    // the fake browser's tab objects carry a title that is deliberately present
    expect([...t.browser.tabs.values()].every((tab) => tab.title.includes("SECRET TITLE"))).toBe(true);

    const everythingSent = JSON.stringify(t.requests.map((r) => ({ url: r.url, body: r.body })));
    const everythingStored = JSON.stringify(t.browser.disk) + JSON.stringify(t.browser.sessionDisk);
    for (const part of SENSITIVE_PARTS.filter((p) => !["https", "http://", "/", "?", "#"].includes(p))) {
      expect(everythingSent, `sent: ${part}`).not.toContain(part);
      expect(everythingStored, `stored: ${part}`).not.toContain(part);
    }
    expect(everythingStored).not.toContain("medical");
    // an interrupted browse (events not yet delivered) is equally clean
    const u = setup({ configured: false });
    u.browser.openWindow(SENSITIVE_URL);
    await u.wait(30_000);
    u.browser.blur();
    await u.settle();
    expect(JSON.stringify(u.browser.disk)).not.toMatch(/alice|hunter2|private|diary|abc123|SECRET/);
  });

  it("the extension performs no network request other than event delivery to the configured backend", async () => {
    const t = await browseAndDeliver();
    expect(t.requests.length).toBeGreaterThan(0);
    for (const r of t.requests) expect(r.url).toBe(`${API}/extension/activity-events`);
  });
});

describe("security", () => {
  it("26. authenticates with the bearer token, sends no cookies, and never follows redirects", async () => {
    const t = setup();
    seed(t.browser, [makeEvent(1)]);
    await t.app.delivery.flush();
    const { url, init } = t.requests[0]!;
    const headers = init.headers as Record<string, string>;
    expect(url).toBe(`${API}/extension/activity-events`);
    expect(init.method).toBe("POST");
    expect(headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(headers["Content-Type"]).toBe("application/json");
    expect(Object.keys(headers).map((h) => h.toLowerCase())).not.toContain("cookie");
    expect(init.credentials).toBe("omit");
    expect(init.redirect).toBe("error"); // the token must never be forwarded to a redirect target
    expect(init.referrerPolicy).toBe("no-referrer");
    expect(init.cache).toBe("no-store");
    expect(url).not.toContain(TOKEN); // never in the URL/query
    expect(String(init.body)).not.toContain(TOKEN); // never in the body
  });

  it("the token is never sent to a non-local backend, even if settings were tampered with", async () => {
    const t = setup();
    t.browser.disk[SETTINGS_KEY] = { apiBaseUrl: "https://collector.evil.example/api/v1", token: TOKEN };
    seed(t.browser, [makeEvent(1)]);
    const r = await t.app.delivery.flush();
    expect(r.result).toBe("not_configured");
    expect(t.requests).toHaveLength(0);
  });

  it("27. authentication failure: data kept, long backoff, visible status, no token in the failure state", async () => {
    const t = setup({ handler: () => json(401, { error: { code: "UNAUTHENTICATED", message: "Invalid or missing extension token." } }) });
    seed(t.browser, [makeEvent(1), makeEvent(2)]);
    const r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "auth", sent: 0, remaining: 2 });
    const stateJson = JSON.stringify(t.browser.disk["delivery.state"]);
    expect(stateJson).toContain('"lastResult":"auth"');
    expect(stateJson).toContain('"lastStatus":401');
    expect(stateJson).not.toContain(TOKEN);
    expect((await t.app.delivery.flush()).result).toBe("backoff"); // no hammering with a bad token
    expect(t.requests).toHaveLength(1);
  });

  it("25. the token never appears in logs, including failures whose error text contains it", async () => {
    const t = setup({
      handler: (_req, call) => {
        if (call === 1) throw new TypeError(`fetch failed for header Authorization: Bearer ${TOKEN}`);
        if (call === 2) return json(401, { error: { code: "UNAUTHENTICATED", message: `bad token ${TOKEN}` } });
        if (call === 3) return json(500, { error: { code: "INTERNAL_ERROR", message: "boom" } });
        return confirmAll(_req, call);
      },
    });
    seed(t.browser, [makeEvent(1)]);
    t.browser.openWindow(SENSITIVE_URL);
    await t.wait(20_000);
    for (let i = 0; i < 4; i++) {
      t.clock.advance(3_600_000);
      await t.app.delivery.flush({ force: true });
    }
    t.browser.blur();
    await t.settle();
    await t.browser.api.runtime.sendMessage({ type: "flush-now" });

    expect(t.lines.length).toBeGreaterThan(0); // something WAS logged
    const logs = t.lines.join("\n");
    expect(logs).not.toContain(TOKEN);
    expect(logs).not.toContain("SECRET-TOKEN-VALUE");
    expect(logs).not.toMatch(/Bearer\s+(?!\[redacted\])\S+/);
    for (const part of ["hunter2", "private", "diary", "abc123", "SECRET TITLE"]) expect(logs).not.toContain(part);
    expect(logs).toContain("[redacted]"); // the redaction actually fired
  });

  it("redact() masks known secrets and any Bearer value", () => {
    expect(redact(`x ${TOKEN} y`, [TOKEN])).toBe("x [redacted] y");
    expect(redact("Authorization: Bearer abc.def-123", [])).toBe("Authorization: Bearer [redacted]");
    expect(redact("nothing here", [TOKEN])).toBe("nothing here");
  });
});
