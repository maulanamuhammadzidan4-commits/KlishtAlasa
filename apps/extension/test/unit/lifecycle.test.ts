import { describe, expect, it } from "vitest";
import { CURRENT_KEY, GAP_MS, MAX_SEGMENT_MS } from "../../src/core/tracker";
import type { ActivityEventPayload } from "../../src/core/types";
import { FakeBrowser } from "../helpers/fakes";
import { setup as baseSetup } from "../helpers/harness";

/** Lifecycle tests observe the local queue, so delivery is not configured. */
const setup = (options: Parameters<typeof baseSetup>[0] = {}) =>
  baseSetup({ configured: false, ...options });

const ms = (iso: string): number => Date.parse(iso);
const dur = (e: ActivityEventPayload): number => ms(e.ended_at) - ms(e.started_at);
const current = (b: FakeBrowser) => (b.disk[CURRENT_KEY] ?? null) as { domain: string } | null;

describe("foreground lifecycle tracking", () => {
  it("1. tracks the active tab while its window is focused", async () => {
    const t = setup();
    const t0 = t.clock.now();
    t.browser.openWindow("https://a.example.org/page?q=1");
    await t.settle();
    expect(current(t.browser)?.domain).toBe("a.example.org");
    expect(t.pending()).toHaveLength(0); // still open: nothing completed yet

    await t.wait(30_000);
    t.browser.blur();
    await t.settle();

    const [event, ...rest] = t.pending();
    expect(rest).toHaveLength(0);
    expect(event).toMatchObject({ browser: "chrome", domain: "a.example.org" });
    expect(ms(event!.started_at)).toBe(t0);
    expect(dur(event!)).toBe(30_000);
    expect(event!.started_at.endsWith("Z")).toBe(true); // UTC
  });

  it("2. switching tabs closes the old session and opens the new one with no gap or overlap", async () => {
    const t = setup();
    const { windowId } = t.browser.openWindow("https://a.example.org/");
    const tabB = t.browser.openTab(windowId, "https://b.example.net/", { activate: false });
    await t.wait(10_000);
    t.browser.activateTab(tabB);
    await t.wait(20_000);
    t.browser.blur();
    await t.settle();

    const [a, b] = t.pending();
    expect([a!.domain, dur(a!)]).toEqual(["a.example.org", 10_000]);
    expect([b!.domain, dur(b!)]).toEqual(["b.example.net", 20_000]);
    expect(a!.ended_at).toBe(b!.started_at);
  });

  it("3. navigating the active tab to another domain starts a new session; same-domain navigation does not", async () => {
    const t = setup();
    const { tabId } = t.browser.openWindow("https://a.example.org/one");
    await t.wait(5_000);
    t.browser.navigate(tabId, "https://a.example.org/two#frag"); // same domain
    await t.wait(5_000);
    t.browser.navigate(tabId, "https://other.example.net/"); // different domain
    await t.wait(7_000);
    t.browser.blur();
    await t.settle();

    const events = t.pending();
    expect(events.map((e) => [e.domain, dur(e)])).toEqual([
      ["a.example.org", 10_000],
      ["other.example.net", 7_000],
    ]);
  });

  it("4. losing window focus ends the session and nothing is counted while unfocused", async () => {
    const t = setup();
    t.browser.openWindow("https://a.example.org/");
    await t.wait(15_000);
    t.browser.blur();
    await t.settle();
    expect(current(t.browser)).toBeNull();

    await t.wait(10 * 60_000); // ten minutes in another application, heartbeats keep firing
    expect(t.pending()).toHaveLength(1);
    expect(dur(t.pending()[0]!)).toBe(15_000);
  });

  it("5. regaining focus starts a NEW session with a new event id", async () => {
    const t = setup();
    const { windowId } = t.browser.openWindow("https://a.example.org/");
    await t.wait(10_000);
    t.browser.blur();
    await t.wait(60_000);
    t.browser.focusWindow(windowId);
    await t.wait(20_000);
    t.browser.blur();
    await t.settle();

    const [first, second] = t.pending();
    expect(first!.event_id).not.toBe(second!.event_id);
    expect([dur(first!), dur(second!)]).toEqual([10_000, 20_000]);
    expect(ms(second!.started_at) - ms(first!.ended_at)).toBe(60_000); // the blurred minute is excluded
  });

  it("6. closing the active tab ends its session; the newly active tab begins", async () => {
    const t = setup();
    const { windowId, tabId } = t.browser.openWindow("https://a.example.org/");
    t.browser.openTab(windowId, "https://b.example.net/", { activate: false });
    await t.wait(10_000);
    t.browser.closeTab(tabId);
    await t.wait(10_000);
    t.browser.blur();
    await t.settle();
    expect(t.pending().map((e) => [e.domain, dur(e)])).toEqual([
      ["a.example.org", 10_000],
      ["b.example.net", 10_000],
    ]);
  });

  it("7. closing the focused window ends the session (and handing focus to another window is tracked)", async () => {
    const t = setup();
    const w1 = t.browser.openWindow("https://a.example.org/");
    const w2 = t.browser.openWindow("https://b.example.net/", { focus: false });
    await t.wait(10_000);
    t.browser.closeWindow(w1.windowId, { refocus: w2.windowId });
    await t.wait(10_000);
    t.browser.closeWindow(w2.windowId); // last window: nothing left in the foreground
    await t.wait(60_000);

    expect(t.pending().map((e) => [e.domain, dur(e)])).toEqual([
      ["a.example.org", 10_000],
      ["b.example.net", 10_000],
    ]);
    expect(current(t.browser)).toBeNull();
  });

  it("8. no event is produced while the browser never has focus", async () => {
    const t = setup();
    t.browser.openWindow("https://a.example.org/", { focus: false });
    await t.wait(30 * 60_000);
    expect(t.pending()).toHaveLength(0);
    expect(current(t.browser)).toBeNull();
  });

  it("9a. moving focus between windows leaves only one foreground session at a time", async () => {
    const t = setup();
    const w1 = t.browser.openWindow("https://a.example.org/");
    const w2 = t.browser.openWindow("https://b.example.net/", { focus: false });
    await t.wait(10_000);
    t.browser.focusWindow(w2.windowId, { flicker: true });
    await t.wait(10_000);
    t.browser.focusWindow(w1.windowId);
    await t.wait(10_000);
    t.browser.blur();
    await t.settle();

    const events = t.pending();
    for (let i = 1; i < events.length; i++) {
      expect(ms(events[i]!.started_at)).toBeGreaterThanOrEqual(ms(events[i - 1]!.ended_at));
    }
    const total = (d: string) => events.filter((e) => e.domain === d).reduce((s, e) => s + dur(e), 0);
    expect(total("a.example.org")).toBe(20_000);
    expect(total("b.example.net")).toBe(10_000);
  });

  it("9b. randomised sessions never overlap and foreground time matches ground truth exactly", async () => {
    // deterministic PRNG (mulberry32)
    let seed = 20261216;
    const rnd = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T,>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)]!;
    const urls = [
      "https://a.example.org/x", "https://b.example.net/", "https://c.example.com/?s=1",
      "chrome://settings", "about:blank", "https://www.d.example.io/",
    ];
    const domainOf = (u: string): string | null => (u.startsWith("http") ? new URL(u).hostname : null);

    const t = setup();
    const truth = new Map<string, number>();
    const windows: number[] = [];
    const groundTruthDomain = (): string | null => {
      const w = t.browser.focusedWindowId;
      const tab = [...t.browser.tabs.values()].find((x) => x.windowId === w && x.active);
      return tab ? domainOf(tab.url) : null;
    };

    for (let step = 0; step < 400; step++) {
      const dt = 1_000 + Math.floor(rnd() * 119_000); // 1..120 s
      const before = groundTruthDomain();
      await t.wait(dt);
      if (before) truth.set(before, (truth.get(before) ?? 0) + dt);

      const action = Math.floor(rnd() * 8);
      const tabs = [...t.browser.tabs.values()];
      if (action === 0 || windows.length === 0) {
        windows.push(t.browser.openWindow(pick(urls), { focus: rnd() < 0.7 }).windowId);
      } else if (action === 1) t.browser.focusWindow(pick(windows), { flicker: rnd() < 0.3 });
      else if (action === 2) t.browser.blur();
      else if (action === 3 && tabs.length) t.browser.activateTab(pick(tabs).id);
      else if (action === 4 && tabs.length) t.browser.navigate(pick(tabs).id, pick(urls));
      else if (action === 5) t.browser.openTab(pick(windows), pick(urls), { activate: rnd() < 0.6 });
      else if (action === 6 && tabs.length > 1) {
        const victim = pick(tabs);
        t.browser.closeTab(victim.id);
        if (![...t.browser.tabs.values()].some((x) => x.windowId === victim.windowId)) {
          // never leave an empty window behind
          t.browser.closeWindow(victim.windowId);
          windows.splice(windows.indexOf(victim.windowId), 1);
        }
      }
      await t.settle();
    }
    const last = groundTruthDomain();
    await t.wait(30_000);
    if (last) truth.set(last, (truth.get(last) ?? 0) + 30_000);
    t.browser.blur();
    await t.settle();

    const events = t.pending();
    expect(events.length).toBeGreaterThan(50);
    // 1. no overlap anywhere
    for (let i = 1; i < events.length; i++) {
      expect(ms(events[i]!.started_at)).toBeGreaterThanOrEqual(ms(events[i - 1]!.ended_at));
    }
    // 2. per-domain foreground time equals the ground truth exactly
    const measured = new Map<string, number>();
    for (const e of events) measured.set(e.domain, (measured.get(e.domain) ?? 0) + dur(e));
    expect(Object.fromEntries([...measured].sort())).toEqual(Object.fromEntries([...truth].sort()));
    // 3. unique ids, internal pages never tracked
    expect(new Set(events.map((e) => e.event_id)).size).toBe(events.length);
    expect(events.every((e) => !e.domain.includes("settings") && e.domain !== "blank")).toBe(true);
  });
});

describe("edge cases", () => {
  it("does not track browser-internal pages", async () => {
    const t = setup();
    const { tabId } = t.browser.openWindow("chrome://newtab/");
    await t.wait(20_000);
    expect(current(t.browser)).toBeNull();
    t.browser.navigate(tabId, "https://a.example.org/");
    await t.wait(10_000);
    t.browser.navigate(tabId, "about:preferences");
    await t.wait(20_000);
    expect(t.pending().map((e) => [e.domain, dur(e)])).toEqual([["a.example.org", 10_000]]);
  });

  it("stops when a non-page window (devtools) or an invisible private window has focus", async () => {
    const t = setup();
    t.browser.openWindow("https://a.example.org/");
    const dev = t.browser.openWindow("https://devtools.example/", { type: "devtools", focus: false });
    const priv = t.browser.openWindow("https://private.example.org/", { hidden: true, focus: false });
    await t.wait(10_000);
    t.browser.focusWindow(dev.windowId);
    await t.wait(10_000);
    t.browser.focusWindow(priv.windowId);
    await t.wait(10_000);
    t.browser.blur();
    await t.settle();
    expect(t.pending().map((e) => [e.domain, dur(e)])).toEqual([["a.example.org", 10_000]]);
  });

  it("splits foreground stretches longer than the maximum segment (API limit is 24 h)", async () => {
    const t = setup();
    t.browser.openWindow("https://a.example.org/");
    await t.wait(MAX_SEGMENT_MS * 2 + 30 * 60_000);
    t.browser.blur();
    await t.settle();
    const events = t.pending();
    expect(events.map(dur)).toEqual([MAX_SEGMENT_MS, MAX_SEGMENT_MS, 30 * 60_000]);
    expect(events.every((e) => dur(e) < 24 * 3_600_000)).toBe(true);
  });

  it("computer sleep: time without any heartbeat is not counted", async () => {
    const t = setup();
    t.browser.openWindow("https://a.example.org/");
    await t.wait(60_000); // last heartbeat here
    t.clock.advance(2 * 3_600_000); // machine asleep: no alarms fire
    expect(2 * 3_600_000).toBeGreaterThan(GAP_MS);
    await t.app.tracker.trigger("wake");
    t.browser.blur();
    await t.settle();
    const events = t.pending();
    expect(events).toHaveLength(1);
    expect(dur(events[0]!)).toBe(60_000); // credited only up to the last heartbeat
  });

  it("service worker restart while the same page stays in the foreground keeps ONE session", async () => {
    const t = setup();
    t.browser.openWindow("https://a.example.org/");
    await t.wait(60_000);
    const t2 = setup({ browser: t.browser, clock: t.clock, idStart: 100 }); // new worker, same browser + storage
    await t2.wait(60_000);
    t2.browser.blur();
    await t2.settle();
    const events = t2.pending();
    expect(events).toHaveLength(1);
    expect(dur(events[0]!)).toBe(120_000);
  });

  it("browser restart: the open session ends at its last heartbeat and nothing is invented", async () => {
    const t = setup();
    t.browser.openWindow("https://a.example.org/");
    await t.wait(60_000);
    const lastHeartbeat = t.clock.now();
    t.clock.advance(90_000); // browser killed 90 s later (< gap threshold): still must not count
    const restarted = t.browser.quit(); // storage.local persists; windows and storage.session are gone
    const t2 = setup({ browser: restarted, clock: t.clock, idStart: 100 });
    await t2.settle(); // NOTE: no onStartup event needed, the fresh browser session is detected
    expect(current(restarted)).toBeNull(); // no window focused after the restart

    const events = t2.pending();
    expect(events).toHaveLength(1);
    expect(events[0]!.ended_at).toBe(new Date(lastHeartbeat).toISOString());
    expect(dur(events[0]!)).toBe(60_000);
  });

  it("drops sessions shorter than one second and never emits events with end <= start", async () => {
    const t = setup();
    const { windowId } = t.browser.openWindow("https://a.example.org/");
    const tabB = t.browser.openTab(windowId, "https://b.example.net/", { activate: false });
    await t.settle();
    t.clock.advance(400);
    t.browser.activateTab(tabB);
    await t.settle();
    t.clock.advance(5_000);
    t.browser.blur();
    await t.settle();
    expect(t.pending().map((e) => [e.domain, dur(e)])).toEqual([["b.example.net", 5_000]]);
  });

  it("a system clock that jumps backwards never produces a negative or invalid event", async () => {
    const t = setup();
    t.browser.openWindow("https://a.example.org/");
    await t.wait(60_000);
    t.clock.advance(-3_600_000); // clock set back one hour
    t.browser.blur();
    await t.settle();
    for (const e of t.pending()) expect(ms(e.ended_at)).toBeGreaterThan(ms(e.started_at));
  });
});
