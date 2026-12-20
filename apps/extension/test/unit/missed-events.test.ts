import { describe, expect, it } from "vitest";
import { POLL_MS } from "../../src/app";
import type { ActivityEventPayload } from "../../src/core/types";
import { setup as baseSetup } from "../helpers/harness";

const setup = (o: Parameters<typeof baseSetup>[0] = {}) => baseSetup({ configured: false, ...o });
const ms = (iso: string): number => Date.parse(iso);
const dur = (e: ActivityEventPayload): number => ms(e.ended_at) - ms(e.started_at);

/**
 * Real-browser finding (Chromium 159 on Linux): when another application takes
 * focus, windows.getAll() reports focused=false but windows.onFocusChanged does
 * not always fire. The poll is the safety net; its error is bounded by one interval.
 */
describe("browsers that miss focus events", () => {
  it("a blur WITHOUT any event is detected by the poll within one poll interval", async () => {
    const t = setup();
    t.browser.openWindow("https://a.example.org/");
    await t.waitPolling(10_000);
    t.browser.blurSilently();
    const blurAt = t.clock.now();
    await t.waitPolling(30_000); // user is in another application for 30 s
    const [event] = t.pending();
    expect(t.pending()).toHaveLength(1);
    const overcount = ms(event!.ended_at) - blurAt;
    expect(overcount).toBeGreaterThanOrEqual(0);
    expect(overcount).toBeLessThanOrEqual(POLL_MS);
    expect(dur(event!)).toBeLessThanOrEqual(10_000 + POLL_MS);
  });

  it("regained focus without an event is picked up by the poll", async () => {
    const t = setup();
    const { windowId } = t.browser.openWindow("https://a.example.org/", { focus: false });
    await t.waitPolling(15_000);
    expect(t.pending()).toHaveLength(0);
    t.browser.focusSilently(windowId);
    const focusAt = t.clock.now();
    await t.waitPolling(12_000);
    t.browser.blur();
    await t.settle();
    const [event] = t.pending();
    expect(ms(event!.started_at) - focusAt).toBeLessThanOrEqual(POLL_MS);
  });

  it("random mix of silent and normal focus changes stays within one poll interval per transition", async () => {
    let seed = 7;
    const rnd = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    const t = setup();
    const w = [t.browser.openWindow("https://a.example.org/", { focus: false }).windowId, t.browser.openWindow("https://b.example.net/", { focus: false }).windowId];
    let truthMs = 0;
    let transitions = 0;
    let focused = false;
    for (let i = 0; i < 120; i++) {
      const dt = 6_000 + Math.floor(rnd() * 20_000);
      if (focused) truthMs += dt;
      await t.waitPolling(dt);
      const silent = rnd() < 0.5;
      focused = rnd() < 0.6;
      transitions += 1;
      if (!focused) silent ? t.browser.blurSilently() : t.browser.blur();
      else {
        const id = w[Math.floor(rnd() * 2)]!;
        silent ? t.browser.focusSilently(id) : t.browser.focusWindow(id);
      }
    }
    await t.waitPolling(9_000);
    t.browser.blur();
    await t.settle();
    const measured = t.pending().reduce((s, e) => s + dur(e), 0);
    expect(Math.abs(measured - truthMs)).toBeLessThanOrEqual(transitions * POLL_MS);
    const events = t.pending();
    for (let i = 1; i < events.length; i++) expect(ms(events[i]!.started_at)).toBeGreaterThanOrEqual(ms(events[i - 1]!.ended_at));
  });
});

/**
 * Real-browser finding (Firefox 162): minimizing the focused window leaves
 * windows.getAll() reporting focused=true (state "minimized") and fires no event.
 */
describe("minimized windows", () => {
  it("Firefox quirk: a minimized window that still reports focused=true stops the session within one poll", async () => {
    const t = setup();
    const { windowId } = t.browser.openWindow("https://a.example.org/");
    await t.waitPolling(9_000);
    t.browser.minimizeWindow(windowId, { firefoxQuirk: true });
    const minimizedAt = t.clock.now();
    await t.waitPolling(30_000); // the window stays minimized for 30 s
    const [event] = t.pending();
    expect(t.pending()).toHaveLength(1);
    expect(ms(event!.ended_at) - minimizedAt).toBeLessThanOrEqual(POLL_MS);
    expect(dur(event!)).toBeLessThanOrEqual(9_000 + POLL_MS); // no growth while minimized

    t.browser.restoreWindow(windowId);
    await t.waitPolling(6_000);
    t.browser.blur();
    await t.settle();
    expect(t.pending()).toHaveLength(2); // a NEW session after restoring
    const [first, second] = t.pending();
    expect(second!.event_id).not.toBe(first!.event_id);
    expect(ms(second!.started_at)).toBeGreaterThanOrEqual(ms(first!.ended_at));
  });

  it("Chromium-like: minimizing reports focus loss and ends the session at once", async () => {
    const t = setup();
    const { windowId } = t.browser.openWindow("https://a.example.org/");
    await t.wait(10_000);
    t.browser.minimizeWindow(windowId);
    await t.settle();
    expect(t.pending().map(dur)).toEqual([10_000]);
  });

  it("without the minimized check the Firefox quirk would keep counting (documents why the guard exists)", async () => {
    const t = setup();
    const { windowId } = t.browser.openWindow("https://a.example.org/");
    await t.waitPolling(6_000);
    t.browser.minimizeWindow(windowId, { firefoxQuirk: true });
    await t.waitPolling(60_000);
    expect(t.pending().length).toBe(1); // closed; an unguarded tracker would still have an open session and no event
  });
});
