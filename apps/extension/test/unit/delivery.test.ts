import { describe, expect, it } from "vitest";
import { TICK_ALARM } from "../../src/app";
import {
  AUTH_BACKOFF_MS, BASE_BACKOFF_MS, MAX_BACKOFF_MS, STATE_KEY, type DeliveryState,
} from "../../src/core/delivery";
import { listPendingEvents } from "../../src/core/queue";
import { validateEvent } from "../../src/core/validate";
import { createLocalStore } from "../../src/browser/storage";
import { FakeBrowser } from "../helpers/fakes";
import {
  confirmAll, json, makeEvent, seed, setup, type FetchHandler,
} from "../helpers/harness";

const state = (b: FakeBrowser) => b.disk[STATE_KEY] as DeliveryState;
const evtKeys = (b: FakeBrowser) => Object.keys(b.disk).filter((k) => k.startsWith("evt:"));
const deadKeys = (b: FakeBrowser) => Object.keys(b.disk).filter((k) => k.startsWith("dead:"));

describe("event delivery", () => {
  it("16. sends events in batches of at most 100, oldest first", async () => {
    const t = setup();
    const events = Array.from({ length: 250 }, (_, i) => makeEvent(i));
    seed(t.browser, [...events].reverse()); // insertion order must not matter
    const report = await t.app.delivery.flush();

    expect(report).toMatchObject({ result: "ok", sent: 250, remaining: 0 });
    expect(t.requests.map((r) => r.body.events.length)).toEqual([100, 100, 50]);
    const sent = t.requests.flatMap((r) => r.body.events.map((e) => e.event_id));
    expect(sent).toEqual(events.map((e) => e.event_id));
    expect(evtKeys(t.browser)).toHaveLength(0);
  });

  it("17. keeps events and retries with exponential, capped backoff when the backend is unavailable", async () => {
    const t = setup({
      handler: () => {
        throw new TypeError("fetch failed");
      },
    });
    seed(t.browser, [makeEvent(1), makeEvent(2)]);

    let r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "network", sent: 0, remaining: 2 });
    expect(state(t.browser).nextAttemptAt - t.clock.now()).toBe(BASE_BACKOFF_MS); // random()=0.5 -> no jitter

    // not due yet: no request is made, even if flush is triggered again
    const calls = t.requests.length;
    expect((await t.app.delivery.flush()).result).toBe("backoff");
    expect(t.requests).toHaveLength(calls);

    const delays: number[] = [];
    for (let i = 0; i < 8; i++) {
      t.clock.advance(MAX_BACKOFF_MS + 1);
      await t.app.delivery.flush();
      delays.push(state(t.browser).nextAttemptAt - t.clock.now());
    }
    expect(delays[0]).toBe(2 * BASE_BACKOFF_MS);
    expect(delays[1]).toBe(4 * BASE_BACKOFF_MS);
    expect(Math.max(...delays)).toBe(MAX_BACKOFF_MS); // capped, never more aggressive than 1/min
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(BASE_BACKOFF_MS);
    expect(evtKeys(t.browser)).toHaveLength(2); // nothing lost

    // backend comes back: delivered, backoff reset
    t.setHandler(confirmAll);
    t.clock.advance(MAX_BACKOFF_MS + 1);
    r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "ok", sent: 2, remaining: 0 });
    expect(state(t.browser)).toMatchObject({ failures: 0, nextAttemptAt: 0, lastResult: "ok" });
  });

  it("uses jittered backoff within +-20%", async () => {
    const lows: number[] = [];
    for (const rnd of [0, 1]) {
      const t = setup({ handler: () => { throw new TypeError("x"); } });
      (t.app.delivery as unknown as { random: () => number }).random = () => rnd;
      seed(t.browser, [makeEvent(1)]);
      await t.app.delivery.flush();
      lows.push(state(t.browser).nextAttemptAt - t.clock.now());
    }
    expect(lows).toEqual([Math.round(BASE_BACKOFF_MS * 0.8), Math.round(BASE_BACKOFF_MS * 1.2)]);
  });

  it("18. queued events survive a browser restart and are delivered afterwards", async () => {
    const t = setup({ handler: () => { throw new TypeError("offline"); } });
    t.browser.openWindow("https://a.example.org/");
    await t.wait(30_000);
    t.browser.blur();
    await t.wait(1_000); // tick tries and fails to deliver
    const queued = t.pending().map((e) => e.event_id);
    expect(queued).toHaveLength(1);

    const restarted = t.browser.quit(); // restart: only storage.local survives
    const t2 = setup({ browser: restarted, clock: t.clock, idStart: 500 });
    expect(t2.pending().map((e) => e.event_id)).toEqual(queued);
    t2.clock.advance(MAX_BACKOFF_MS + 1);
    await restarted.fireAlarm(TICK_ALARM);
    expect(t2.requests.at(-1)!.body.events.map((e) => e.event_id)).toEqual(queued);
    expect(t2.pending()).toHaveLength(0);
  });

  it("19. duplicate delivery: same event_id is stored once locally, resent with identical id/payload, duplicates count as confirmed", async () => {
    const t = setup({ handler: () => { throw new TypeError("offline"); } });
    const event = makeEvent(7);
    seed(t.browser, [event]);
    seed(t.browser, [event]); // re-enqueue the same event: still one entry
    expect(evtKeys(t.browser)).toHaveLength(1);

    await t.app.delivery.flush();
    t.clock.advance(MAX_BACKOFF_MS + 1);
    await t.app.delivery.flush();
    expect(t.requests).toHaveLength(2);
    expect(t.requests[1]!.body).toEqual(t.requests[0]!.body); // never a new id for the same event

    // server already has it (e.g. the first response was lost): reported as duplicate
    t.setHandler(({ body }) => json(200, { data: { received: body.events.length, accepted: 0, duplicates: body.events.length } }));
    t.clock.advance(MAX_BACKOFF_MS + 1);
    const r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "ok", sent: 1 });
    expect(evtKeys(t.browser)).toHaveLength(0);
  });

  it("20. an event leaves the queue only after the server confirms it", async () => {
    let presentDuringRequest = -1;
    const t = setup();
    t.setHandler((req) => {
      presentDuringRequest = evtKeys(t.browser).length; // request in flight: nothing removed yet
      return confirmAll(req, 1);
    });
    seed(t.browser, [makeEvent(1), makeEvent(2), makeEvent(3)]);
    await t.app.delivery.flush();
    expect(presentDuringRequest).toBe(3);
    expect(evtKeys(t.browser)).toHaveLength(0);

    const unconfirmed: [string, FetchHandler][] = [
      ["HTTP 500", () => json(500, { error: { code: "INTERNAL_ERROR", message: "x" } })],
      ["200 but accepted+duplicates != sent", ({ body }) => json(200, { data: { received: body.events.length, accepted: 1, duplicates: 0 } })],
      ["200 but received != sent", () => json(200, { data: { received: 0, accepted: 0, duplicates: 0 } })],
      ["200 with non-JSON body", () => new Response("<html>proxy</html>", { status: 200 })],
      ["200 with no data envelope", () => json(200, { ok: true })],
    ];
    for (const [label, handler] of unconfirmed) {
      const u = setup({ handler });
      seed(u.browser, [makeEvent(1), makeEvent(2)]);
      const r = await u.app.delivery.flush();
      expect(evtKeys(u.browser), label).toHaveLength(2);
      expect(r.sent, label).toBe(0);
      expect(r.result, label).not.toBe("ok");
    }
  });

  it("21. handles error responses: auth, not-configured, rate limit, server errors", async () => {
    for (const status of [401, 403]) {
      const t = setup({ handler: () => json(status, { error: { code: "X", message: "x" } }) });
      seed(t.browser, [makeEvent(1)]);
      const r = await t.app.delivery.flush();
      expect(r.result).toBe("auth");
      expect(evtKeys(t.browser)).toHaveLength(1); // never discarded
      expect(state(t.browser).nextAttemptAt - t.clock.now()).toBeGreaterThanOrEqual(AUTH_BACKOFF_MS);
      expect(state(t.browser).lastStatus).toBe(status);
    }
    for (const status of [429, 500, 502, 503]) {
      const t = setup({ handler: () => json(status, { error: { code: "X", message: "x" } }) });
      seed(t.browser, [makeEvent(1)]);
      expect((await t.app.delivery.flush()).result).toBe("server");
      expect(state(t.browser).lastStatus).toBe(status);
      expect(evtKeys(t.browser)).toHaveLength(1);
      expect(state(t.browser).nextAttemptAt - t.clock.now()).toBeLessThanOrEqual(MAX_BACKOFF_MS * 1.2);
    }
  });

  it("fixing the settings resets a long auth backoff and retries immediately", async () => {
    const t = setup({ handler: () => json(401, { error: { code: "UNAUTHENTICATED", message: "x" } }) });
    seed(t.browser, [makeEvent(1)]);
    await t.app.delivery.flush();
    expect((await t.app.delivery.flush()).result).toBe("backoff");

    t.setHandler(confirmAll); // the user pasted the right token
    const reply = (await t.browser.api.runtime.sendMessage({ type: "settings-changed" })) as {
      ok: boolean; report: { result: string; sent: number };
    };
    expect(reply.ok).toBe(true);
    expect(reply.report).toMatchObject({ result: "ok", sent: 1 });
    expect(evtKeys(t.browser)).toHaveLength(0);
  });

  it("413: retries with progressively smaller batches", async () => {
    const t = setup({
      handler: (req) => (req.body.events.length > 2 ? json(413, { error: { code: "PAYLOAD_TOO_LARGE", message: "x" } }) : confirmAll(req, 1)),
    });
    seed(t.browser, Array.from({ length: 8 }, (_, i) => makeEvent(i)));
    const r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "ok", sent: 8 });
    expect(t.requests.map((x) => x.body.events.length)).toEqual([8, 4, 2, 2, 2, 2]);
  });

  it.each([409, 422])("%i: isolates the one rejected event, delivers the rest, quarantines the bad one", async (status) => {
    const bad = makeEvent(3);
    const t = setup({
      handler: (req) =>
        req.body.events.some((e) => e.event_id === bad.event_id)
          ? json(status, { error: { code: "X", message: "x" } })
          : confirmAll(req, 1),
    });
    seed(t.browser, Array.from({ length: 6 }, (_, i) => makeEvent(i)));
    const r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "ok", sent: 5, quarantined: 1, remaining: 0 });
    expect(evtKeys(t.browser)).toHaveLength(0);
    expect(deadKeys(t.browser)).toEqual([`dead:${bad.event_id}`]); // kept for inspection, never retried
    expect(state(t.browser).quarantined).toBe(1);
  });

  it("stops (keeps the rest) when many events are rejected: looks like a contract problem, not bad events", async () => {
    const t = setup({ handler: () => json(422, { error: { code: "VALIDATION_ERROR", message: "x" } }) });
    seed(t.browser, Array.from({ length: 20 }, (_, i) => makeEvent(i)));
    const r = await t.app.delivery.flush();
    expect(r.result).toBe("protocol");
    expect(r.quarantined).toBe(5);
    expect(evtKeys(t.browser)).toHaveLength(15);
  });

  it("does nothing without a configured backend (and never contacts the network)", async () => {
    const t = setup({ configured: false });
    seed(t.browser, [makeEvent(1)]);
    const r = await t.app.delivery.flush();
    expect(r.result).toBe("not_configured");
    expect(t.requests).toHaveLength(0);
    expect(evtKeys(t.browser)).toHaveLength(1);
  });

  it("never runs two flushes concurrently", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const t = setup({ handler: async (req) => { await gate; return confirmAll(req, 1); } });
    seed(t.browser, [makeEvent(1)]);
    const a = t.app.delivery.flush();
    const b = t.app.delivery.flush();
    release();
    await Promise.all([a, b]);
    expect(t.requests).toHaveLength(1);
  });

  it("never deletes valid events because the queue is large (old behaviour dropped the oldest ones)", async () => {
    const t = setup({ handler: () => { throw new TypeError("offline"); } });
    const many = Array.from({ length: 10_005 }, (_, i) => makeEvent(i));
    seed(t.browser, many);
    const before = evtKeys(t.browser).length;
    const report = await t.app.delivery.flush();
    expect(report).toMatchObject({ result: "network", sent: 0, quarantined: 0, remaining: 10_005 });
    expect(evtKeys(t.browser)).toHaveLength(before);
    expect(deadKeys(t.browser)).toHaveLength(0);
    expect(t.browser.disk[`evt:${many[0]!.event_id}`]).toBeDefined(); // the OLDEST event is still there
    expect(t.browser.disk[`evt:${many[10_004]!.event_id}`]).toBeDefined();
    expect(Object.keys(state(t.browser))).not.toContain("trimmed"); // the drop counter no longer exists
  });
});

describe("event validation", () => {
  const ok = makeEvent(1);
  it("22. rejects invalid timestamps and malformed events before they can be queued", () => {
    expect(validateEvent(ok)).toBeNull();
    const bad: [string, unknown][] = [
      ["end == start", { ...ok, ended_at: ok.started_at }],
      ["end < start", { ...ok, ended_at: "2026-12-16T07:00:00.000Z" }],
      ["not ISO", { ...ok, started_at: "yesterday" }],
      ["no timezone", { ...ok, started_at: "2026-12-16T08:00:00" }],
      ["offset instead of Z", { ...ok, started_at: "2026-12-16T08:00:00+07:00" }],
      ["impossible date", { ...ok, started_at: "2026-13-45T08:00:00.000Z" }],
      ["NaN", { ...ok, started_at: "NaN" }],
      ["more than 24 h", { ...ok, ended_at: "2026-12-17T08:01:01.000Z", started_at: "2026-12-16T08:00:00.000Z" }],
      ["number timestamps", { ...ok, started_at: 1765872000000 }],
      ["extra field (category)", { ...ok, category: "learning" }],
      ["extra field (url)", { ...ok, url: "https://example.com/x" }],
      ["bad uuid", { ...ok, event_id: "123" }],
      ["bad domain", { ...ok, domain: "https://example.com/" }],
      ["bad browser", { ...ok, browser: "Chrome 120" }],
      ["null", null],
    ];
    for (const [label, event] of bad) expect(validateEvent(event), label).not.toBeNull();
  });

  it("corrupt queue entries are never sent and never deleted: they are kept aside under corrupt:", async () => {
    const t = setup();
    seed(t.browser, [makeEvent(1)]);
    const garbage = { event_id: "x", domain: "http://secret.example/path" };
    const badTime = { ...makeEvent(2), ended_at: "nonsense" };
    t.browser.disk["evt:garbage"] = garbage;
    t.browser.disk["evt:invalid-time"] = badTime;
    const r = await t.app.delivery.flush();
    expect(r.sent).toBe(1);
    expect(JSON.stringify(t.requests)).not.toContain("secret.example");
    expect(evtKeys(t.browser)).toHaveLength(0);
    expect(t.browser.disk["corrupt:garbage"]).toEqual(garbage); // kept, byte for byte
    expect(t.browser.disk["corrupt:invalid-time"]).toEqual(badTime);
    expect(await listPendingEvents(createLocalStore(t.browser.api))).toHaveLength(0);
    expect((await t.app.collectHealth(true)).deadEvents).toBe(2); // visible to the user
  });
});
