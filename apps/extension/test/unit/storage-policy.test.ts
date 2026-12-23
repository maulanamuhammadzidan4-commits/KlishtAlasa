/**
 * Retention and storage-failure policy:
 *  - a valid event is removed ONLY after the server confirmed it
 *  - no count cap, no age limit, no dead-letter expiry deletes events
 *  - event_id never changes across retries
 *  - storage failures are reported explicitly, nothing is silently lost
 */
import { describe, expect, it } from "vitest";
import { TICK_ALARM } from "../../src/app";
import { STATE_KEY, type DeliveryState } from "../../src/core/delivery";
import { assessHealth, QUOTA_ERROR_RATIO, QUOTA_WARN_RATIO, type HealthInput } from "../../src/core/health";
import { QUEUE_WARN_EVENTS } from "../../src/core/queue";
import { CURRENT_KEY, MAX_UNPERSISTED_EVENTS } from "../../src/core/tracker";
import type { ActivityEventPayload } from "../../src/core/types";
import { FakeBrowser } from "../helpers/fakes";
import { confirmAll, json, makeEvent, seed, setup, type FetchHandler } from "../helpers/harness";

const evt = (b: FakeBrowser) =>
  Object.entries(b.disk).filter(([k]) => k.startsWith("evt:")).map(([, v]) => v as ActivityEventPayload);
const ms = (iso: string): number => Date.parse(iso);
const dur = (e: ActivityEventPayload): number => ms(e.ended_at) - ms(e.started_at);
const offline: FetchHandler = () => { throw new TypeError("offline"); };
const health = async (t: ReturnType<typeof setup>) => t.app.collectHealth(true);

describe("queue retention: no automatic deletion", () => {
  it("a very large offline queue keeps every event and every event_id, across many retries", async () => {
    const t = setup({ handler: offline });
    const events = Array.from({ length: 12_000 }, (_, i) => makeEvent(i));
    seed(t.browser, events);
    const ids = events.map((e) => e.event_id).sort();
    for (let i = 0; i < 5; i++) {
      t.clock.advance(31 * 60_000);
      await t.app.delivery.flush();
    }
    expect(evt(t.browser).map((e) => e.event_id).sort()).toEqual(ids);
    // payload unchanged too (same id AND same content on every retry)
    expect(evt(t.browser).find((e) => e.event_id === events[7]!.event_id)).toEqual(events[7]);
    const sent = t.requests.map((r) => JSON.stringify(r.body.events));
    expect(new Set(sent).size).toBe(1); // every retry sent the identical batch
    expect((await health(t)).level).toBe("warning"); // reported, not trimmed
    expect((await health(t)).issues.join(" ")).toMatch(/12000 events are waiting/);
  });

  it("only server-confirmed events disappear; the rest of a large queue is untouched", async () => {
    const t = setup();
    const events = Array.from({ length: 250 }, (_, i) => makeEvent(i));
    seed(t.browser, events);
    let call = 0;
    t.setHandler((req) => (++call === 2 ? json(503, { error: { code: "X", message: "x" } }) : confirmAll(req, call)));
    const report = await t.app.delivery.flush();
    expect(report.sent).toBe(100); // first batch confirmed, second failed
    const left = evt(t.browser).map((e) => e.event_id).sort();
    expect(left).toEqual(events.slice(100).map((e) => e.event_id).sort());
  });

  it("server-rejected events are quarantined and KEPT: the old 500-event dead-letter cap is gone", async () => {
    const t = setup({ handler: () => json(422, { error: { code: "VALIDATION_ERROR", message: "x" } }) });
    seed(t.browser, Array.from({ length: 700 }, (_, i) => makeEvent(i)));
    for (let i = 0; i < 140; i++) await t.app.delivery.flush({ force: true }); // 5 quarantined per flush
    const dead = Object.keys(t.browser.disk).filter((k) => k.startsWith("dead:"));
    expect(dead).toHaveLength(700); // old policy would have deleted down to 500
    expect(evt(t.browser)).toHaveLength(0);
    expect((await health(t)).issues.join(" ")).toMatch(/700 event\(s\) were permanently rejected/);
  });
});

describe("quarantined (dead-letter) events", () => {
  it("are kept byte for byte, never retried as pending events, and never deleted by later flushes", async () => {
    const bad = makeEvent(3);
    const t = setup({
      handler: (req) =>
        req.body.events.some((e) => e.event_id === bad.event_id)
          ? json(409, { error: { code: "CONFLICT", message: "x" } })
          : confirmAll(req, 1),
    });
    seed(t.browser, [makeEvent(1), bad, makeEvent(5)]);
    expect((await t.app.delivery.flush()).quarantined).toBe(1);
    const requestsAtQuarantine = t.requests.length; // the rejected event was sent in a batch and alone (isolation)
    const deadKey = `dead:${bad.event_id}`;
    const snapshot = JSON.stringify(t.browser.disk[deadKey]);
    expect(snapshot).toContain(bad.domain);

    t.setHandler(confirmAll); // from now on the server would accept anything
    for (let i = 0; i < 4; i++) {
      seed(t.browser, [makeEvent(10 + i)]);
      await t.app.delivery.flush({ force: true });
    }
    const sentLater = t.requests.slice(requestsAtQuarantine).flatMap((r) => r.body.events.map((e) => e.event_id));
    expect(sentLater.length).toBeGreaterThan(0);
    expect(sentLater).not.toContain(bad.event_id); // never retried after quarantine
    expect(JSON.stringify(t.browser.disk[deadKey])).toBe(snapshot); // untouched
    expect(evt(t.browser)).toHaveLength(0);
  });

  it("413 on a single event is quarantined too, and the rest still flows", async () => {
    const big = makeEvent(2);
    const t = setup({
      handler: (req) =>
        req.body.events.some((e) => e.event_id === big.event_id)
          ? json(413, { error: { code: "PAYLOAD_TOO_LARGE", message: "x" } })
          : confirmAll(req, 1),
    });
    seed(t.browser, [makeEvent(1), big, makeEvent(3)]);
    const r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "ok", sent: 2, quarantined: 1 });
    expect(Object.keys(t.browser.disk)).toContain(`dead:${big.event_id}`);
  });
});

describe("storage failures are explicit and lose nothing", () => {
  const configured = { configured: false as const };

  it("a failed write keeps finished sessions in memory with their event_id, reports an error, and recovers", async () => {
    const t = setup(configured);
    const { windowId, tabId } = t.browser.openWindow("https://a.example.org/");
    await t.wait(10_000);

    t.browser.failWrites = "QUOTA_BYTES quota exceeded";
    t.browser.navigate(tabId, "https://b.example.net/");
    await t.wait(10_000);
    t.browser.navigate(tabId, "https://c.example.com/");
    await t.wait(10_000);

    const h = await health(t);
    expect(h.level).toBe("error");
    expect(h.tracker).toMatchObject({ unpersistedEvents: 2, paused: false });
    expect(h.tracker.writeError).toContain("QUOTA_BYTES");
    expect(h.issues[0]).toMatch(/held in memory only/);
    expect(t.browser.badge.text).toBe("!"); // visible without opening the options page
    expect(t.browser.badge.color).toBe("#b00020");
    expect(t.lines.some((l) => l.includes("storage write failed"))).toBe(true); // logged, never swallowed

    t.browser.failWrites = null; // space available again
    await t.wait(3_000);
    t.browser.blur();
    await t.settle();

    const events = evt(t.browser).sort((a, b) => a.started_at.localeCompare(b.started_at));
    expect(events.map((e) => [e.domain, dur(e)])).toEqual([
      ["a.example.org", 10_000], ["b.example.net", 10_000], ["c.example.com", 13_000],
    ]);
    expect(new Set(events.map((e) => e.event_id)).size).toBe(3);
    for (let i = 1; i < events.length; i++) expect(ms(events[i]!.started_at)).toBeGreaterThanOrEqual(ms(events[i - 1]!.ended_at));
    const ok = await health(t);
    expect(ok.level).toBe("warning");
    expect(ok.issues.join(" ")).toMatch(/policy/i);
    expect(t.browser.badge.text).toBe("!"); // policy settings remain unavailable, so a warning stays visible
    expect(windowId).toBeGreaterThan(0);
  });

  it("a real quota limit: tracking continues in memory, nothing dropped, persisted once space is freed", async () => {
    const t = setup(configured);
    const filler = "x".repeat(2000);
    t.browser.disk.filler = filler; // simulates data crowding the quota
    t.browser.quotaBytes = JSON.stringify(filler).length + 330; // room for the open session, not for events
    const { tabId } = t.browser.openWindow("https://a.example.org/");
    await t.wait(10_000);
    for (const url of ["https://b.example.net/", "https://c.example.com/", "https://d.example.io/"]) {
      t.browser.navigate(tabId, url);
      await t.wait(5_000);
    }
    const h = await health(t);
    expect(h.level).toBe("error");
    expect(h.tracker.writeError).toMatch(/QUOTA_BYTES/);
    expect(h.tracker.unpersistedEvents).toBeGreaterThanOrEqual(2);

    delete t.browser.disk.filler; // user/system frees space (or the queue was delivered)
    t.browser.quotaBytes = undefined;
    t.browser.blur();
    await t.settle();
    const domains = evt(t.browser).map((e) => e.domain).sort();
    expect(domains).toEqual(["a.example.org", "b.example.net", "c.example.com", "d.example.io"]);
    expect((await health(t)).level).toBe("warning");
    expect((await health(t)).issues.join(" ")).toMatch(/policy/i);
  });

  it("pauses tracking (does NOT drop events) when the in-memory backlog is full, and resumes afterwards", async () => {
    const t = setup(configured);
    const { tabId } = t.browser.openWindow("https://a.example.org/");
    await t.wait(2_000);
    t.browser.failWrites = "disk I/O error";
    for (let i = 0; i < MAX_UNPERSISTED_EVENTS + 20; i++) {
      t.browser.navigate(tabId, `https://site${i}.example.org/`);
      t.clock.advance(2_000);
      await t.app.pollOnce();
    }
    const h = await health(t);
    expect(h.tracker.paused).toBe(true);
    expect(h.tracker.unpersistedEvents).toBeGreaterThanOrEqual(MAX_UNPERSISTED_EVENTS);
    expect(h.issues.join(" ")).toMatch(/PAUSED/);
    const heldWhenPaused = h.tracker.unpersistedEvents;
    t.clock.advance(60_000);
    await t.app.pollOnce(); // still paused: no new events are created
    expect((await health(t)).tracker.unpersistedEvents).toBe(heldWhenPaused);

    t.browser.failWrites = null;
    await t.app.pollOnce(); // backlog is written atomically
    expect(evt(t.browser).length).toBe(heldWhenPaused);
    t.clock.advance(3_000);
    await t.app.pollOnce(); // next poll: tracking resumes with a new session
    expect(new Set(evt(t.browser).map((e) => e.event_id)).size).toBe(heldWhenPaused);
    const after = await health(t);
    expect(after.tracker).toMatchObject({ paused: false, writeError: null, unpersistedEvents: 0 });
    expect(t.browser.disk[CURRENT_KEY]).not.toBeNull(); // a new session is open again
  });

  it("the event_id of a session whose write failed is unchanged when it is finally stored", async () => {
    const t = setup(configured);
    const { tabId } = t.browser.openWindow("https://a.example.org/");
    await t.wait(10_000);
    const openId = (t.browser.disk[CURRENT_KEY] as { eventId: string }).eventId;
    t.browser.failWrites = "I/O";
    t.browser.navigate(tabId, "https://b.example.net/");
    await t.wait(5_000);
    t.browser.failWrites = null;
    await t.wait(3_000);
    expect(evt(t.browser).find((e) => e.domain === "a.example.org")!.event_id).toBe(openId);
  });

  it("delivery: removal of confirmed events fails -> events stay queued, result 'storage', re-sent as duplicates later", async () => {
    const t = setup();
    const events = [makeEvent(1), makeEvent(2)];
    seed(t.browser, events);
    t.browser.failRemoves = "I/O error";
    const r = await t.app.delivery.flush();
    expect(r.result).toBe("storage");
    expect(evt(t.browser)).toHaveLength(2); // server confirmed, local copy kept: nothing lost
    expect((t.browser.disk[STATE_KEY] as DeliveryState).lastResult).toBe("storage");
    expect((await health(t)).level).toBe("error");

    t.browser.failRemoves = null;
    t.setHandler(({ body }) => json(200, { data: { received: body.events.length, accepted: 0, duplicates: body.events.length } }));
    const again = await t.app.delivery.flush({ force: true });
    expect(again).toMatchObject({ result: "ok", sent: 2 });
    expect(evt(t.browser)).toHaveLength(0);
    expect(t.requests[1]!.body.events.map((e) => e.event_id)).toEqual(events.map((e) => e.event_id)); // same ids
  });

  it("delivery: unreadable queue is reported as a storage failure, never as 'ok'/empty", async () => {
    const t = setup();
    seed(t.browser, [makeEvent(1)]);
    t.browser.failReads = "storage unavailable";
    const r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "storage", sent: 0 });
    expect(t.requests).toHaveLength(0);
    t.browser.failReads = null;
    expect(evt(t.browser)).toHaveLength(1);
  });

  it("delivery: a failing state write never breaks delivery", async () => {
    const t = setup();
    seed(t.browser, [makeEvent(1)]);
    t.browser.failWrites = "I/O";
    const r = await t.app.delivery.flush();
    expect(r).toMatchObject({ result: "ok", sent: 1 }); // events were confirmed and removed; only status could not be saved
    expect(evt(t.browser)).toHaveLength(0);
  });

  it("tracker: an unreadable store is surfaced, not swallowed, and tracking continues once readable", async () => {
    const t = setup(configured);
    t.browser.openWindow("https://a.example.org/");
    await t.wait(5_000);
    t.browser.failReads = "storage unavailable";
    await t.app.pollOnce();
    const h = await health(t);
    expect(h.level).toBe("error");
    expect(h.tracker.readError).toContain("storage unavailable");
    expect(h.issues.join(" ")).toMatch(/could not read browser storage/);
    t.browser.failReads = null;
    await t.wait(5_000);
    t.browser.blur();
    await t.settle();
    expect(evt(t.browser).map(dur)).toEqual([10_000]);
    expect((await health(t)).level).toBe("warning");
    expect((await health(t)).issues.join(" ")).toMatch(/policy/i);
  });
});

describe("health assessment", () => {
  const base: HealthInput = {
    tracker: { writeError: null, readError: null, unpersistedEvents: 0, paused: false },
    delivery: null, pendingEvents: 0, deadEvents: 0, bytesInUse: null, quotaBytes: null, storageReadError: null,
  };

  it("ok when nothing is wrong, including browsers that report no byte usage", () => {
    expect(assessHealth(base)).toMatchObject({ level: "ok", issues: [] });
  });

  it("quota thresholds: warning at 80%, error at 95%", () => {
    const q = 10_000_000;
    expect(assessHealth({ ...base, bytesInUse: q * (QUOTA_WARN_RATIO - 0.01), quotaBytes: q }).level).toBe("ok");
    expect(assessHealth({ ...base, bytesInUse: q * QUOTA_WARN_RATIO, quotaBytes: q }).level).toBe("warning");
    const err = assessHealth({ ...base, bytesInUse: q * QUOTA_ERROR_RATIO, quotaBytes: q });
    expect(err.level).toBe("error");
    expect(err.issues[0]).toMatch(/95% full/);
  });

  it("queue size warns but never errors by itself", () => {
    expect(assessHealth({ ...base, pendingEvents: QUEUE_WARN_EVENTS - 1 }).level).toBe("ok");
    expect(assessHealth({ ...base, pendingEvents: QUEUE_WARN_EVENTS }).level).toBe("warning");
  });

  it("errors outrank warnings and are listed first; messages contain no event content", () => {
    const r = assessHealth({
      ...base, pendingEvents: 50_000, deadEvents: 2,
      tracker: { writeError: "QUOTA_BYTES quota exceeded", readError: null, unpersistedEvents: 3, paused: false },
    });
    expect(r.level).toBe("error");
    expect(r.issues[0]).toMatch(/Cannot save activity/);
    expect(r.issues.join(" ")).not.toMatch(/https?:|example\.org/);
  });
});

describe("badge and options entry point", () => {
  it("clicking the toolbar button opens the options page, and the health message is served", async () => {
    const t = setup({ configured: false });
    t.browser.e.actionClicked.emit();
    expect(t.browser.optionsOpened).toBe(1);
    const reply = (await t.browser.api.runtime.sendMessage({ type: "get-health" })) as { ok: boolean; health: { level: string } };
    expect(reply.ok).toBe(true);
    expect(reply.health.level).toBe("warning");
    await t.browser.fireAlarm(TICK_ALARM);
  });
});
