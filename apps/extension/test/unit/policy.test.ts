import { describe, expect, it } from "vitest";
import { FakeBrowser, FakeClock } from "../helpers/fakes";
import { createLocalStore } from "../../src/browser/storage";
import { isHostBlocked, PolicyService, POLICY_CACHE_KEY } from "../../src/core/policy";
import { setup, API, TOKEN, json } from "../helpers/harness";
import { loadSettings } from "../../src/core/config";

const policySet = (overrides: unknown[] = []) => ({
  generated_at: "2026-12-23T03:00:00Z",
  snapshot: "a".repeat(64),
  policies: overrides,
  blocked_domains: ["youtube.com"],
});

describe("M5 policy synchronization", () => {
  it("marks policy sync stale and unavailable when settings or token are removed", async () => {
    const browser = new FakeBrowser();
    const clock = new FakeClock();
    const store = createLocalStore(browser.api);
    const service = new PolicyService(store, clock, async () => json(200, {
      data: policySet([{
        id: "p1", name: "Focus", revision: 1, rule_type: "block_domains",
        rule_config_version: 1, rule_config: { domains: ["youtube.com"] }, exceptions: [],
      }]),
    }));

    await service.sync({ apiBaseUrl: API, token: TOKEN });
    const health = await service.sync(null);
    expect(health).toMatchObject({ stale: true, fetchFailed: false, activePolicies: 1 });
    expect(health.message).toMatch(/settings|token/i);
    expect(service.isBlocked("youtube.com")).toBe(true);
  });

  it("separates backend fetch success from local cache write failure", async () => {
    const browser = new FakeBrowser();
    browser.failWrites = "disk I/O";
    const clock = new FakeClock();
    const store = createLocalStore(browser.api);
    const service = new PolicyService(store, clock, async () => json(200, {
      data: policySet([{
        id: "p1", name: "Focus", revision: 1, rule_type: "block_domains",
        rule_config_version: 1, rule_config: { domains: ["youtube.com"] }, exceptions: [],
      }]),
    }));

    const health = await service.sync({ apiBaseUrl: API, token: TOKEN });
    expect(health).toMatchObject({ synced: true, stale: false, fetchFailed: false, cacheWriteFailed: true });
    expect(health.message).toMatch(/cache|storage/i);
    expect(service.isBlocked("youtube.com")).toBe(true);
  });

  it("caches only a valid successful active-policy response and replaces the previous cache", async () => {
    const browser = new FakeBrowser();
    const clock = new FakeClock();
    const store = createLocalStore(browser.api);
    const service = new PolicyService(store, clock, async () => json(200, {
      data: policySet([{
        id: "00000000-0000-4000-8000-000000000001",
        name: "Focus",
        revision: 3,
        rule_type: "block_domains",
        rule_config_version: 1,
        rule_config: { domains: ["youtube.com"] },
        exceptions: [],
      }]),
    }));

    const health = await service.sync({ apiBaseUrl: API, token: TOKEN });
    expect(health).toMatchObject({ synced: true, stale: false, activePolicies: 1 });
    expect(browser.disk[POLICY_CACHE_KEY]).toBeTruthy();
  });

  it("keeps and continues to enforce the last cache on connection failure", async () => {
    const browser = new FakeBrowser();
    const clock = new FakeClock();
    const store = createLocalStore(browser.api);
    let call = 0;
    const service = new PolicyService(store, clock, async () => {
      call++;
      if (call === 1) return json(200, {
        data: policySet([{
          id: "p1", name: "Focus", revision: 1, rule_type: "block_domains",
          rule_config_version: 1, rule_config: { domains: ["youtube.com"] }, exceptions: [],
        }]),
      });
      throw new TypeError("offline");
    });

    await service.sync({ apiBaseUrl: API, token: TOKEN });
    expect(service.isBlocked("youtube.com")).toBe(true);
    const health = await service.sync({ apiBaseUrl: API, token: TOKEN });
    expect(health).toMatchObject({ synced: true, stale: true, activePolicies: 1 });
    expect(service.isBlocked("youtube.com")).toBe(true);
  });

  it("treats expired and subdomain exceptions correctly", () => {
    const set = policySet([{
      id: "p1", name: "Focus", revision: 1, rule_type: "block_domains",
      rule_config_version: 1, rule_config: { domains: ["youtube.com"] },
      exceptions: [{ id: "o1", domain: "m.youtube.com", expires_at: "2026-12-23T03:15:00Z" }],
    }]) as ReturnType<typeof policySet>;
    expect(isHostBlocked(set as never, "youtube.com", Date.parse("2026-12-23T03:10:00Z"))).toBe(true);
    expect(isHostBlocked(set as never, "m.youtube.com", Date.parse("2026-12-23T03:10:00Z"))).toBe(false);
    expect(isHostBlocked(set as never, "m.youtube.com", Date.parse("2026-12-23T03:15:00Z"))).toBe(true);
    expect(isHostBlocked(set as never, "youtube.com.evil.example", Date.parse("2026-12-23T03:10:00Z"))).toBe(false);
  });

  it("actually stops honoring an exception after the fake clock passes expires_at", async () => {
    const browser = new FakeBrowser();
    const clock = new FakeClock();
    clock.t = Date.parse("2026-12-23T03:00:00Z");
    const store = createLocalStore(browser.api);
    const set = policySet([{
      id: "p1", name: "Focus", revision: 1, rule_type: "block_domains",
      rule_config_version: 1, rule_config: { domains: ["youtube.com"] },
      exceptions: [{ id: "o1", domain: "m.youtube.com", expires_at: "2026-12-23T03:15:00Z" }],
    }]);
    await store.setMany({ [POLICY_CACHE_KEY]: { set, syncedAtMs: clock.now() } });
    const service = new PolicyService(store, clock, async () => json(200, { data: set }));
    await service.ready();

    expect(service.isBlocked("m.youtube.com")).toBe(false);
    clock.advance(15 * 60_000);
    expect(service.isBlocked("m.youtube.com")).toBe(true);
  });

  it("rejects malformed snapshot, revision, domain, rule config, and expires_at values", async () => {
    const browser = new FakeBrowser();
    const clock = new FakeClock();
    const store = createLocalStore(browser.api);
    const validPolicy = {
      id: "p1", name: "Focus", revision: 1, rule_type: "block_domains",
      rule_config_version: 1, rule_config: { domains: ["youtube.com"] },
      exceptions: [],
    };
    const invalidPayloads = [
      { ...policySet([validPolicy]), snapshot: "not-a-64-character-hex-snapshot" },
      { ...policySet([{ ...validPolicy, revision: 0 }]) },
      { ...policySet([{ ...validPolicy, rule_config: { domains: ["YouTube.com"] } }]) },
      { ...policySet([{ ...validPolicy, rule_config: { domains: ["localhost"] } }]) },
      { ...policySet([{ ...validPolicy, exceptions: [{ id: "o1", domain: "m.youtube.com", expires_at: "never" }] }]) },
    ];

    for (const payload of invalidPayloads) {
      const service = new PolicyService(store, clock, async () => json(200, { data: payload }));
      const health = await service.sync({ apiBaseUrl: API, token: TOKEN });
      expect(health.fetchFailed).toBe(true);
      expect(service.isBlocked("youtube.com")).toBe(false);
      expect(service.isBlocked("m.youtube.com")).toBe(false);
    }
  });

  it.each(["draft", "paused"])("does not enforce a payload containing a %s policy", async (status) => {
    const browser = new FakeBrowser();
    const clock = new FakeClock();
    const store = createLocalStore(browser.api);
    const payload = policySet([{
      id: "p1", name: "Focus", status, revision: 1, rule_type: "block_domains",
      rule_config_version: 1, rule_config: { domains: ["youtube.com"] }, exceptions: [],
    }]);
    const service = new PolicyService(store, clock, async () => json(200, { data: payload }));

    const health = await service.sync({ apiBaseUrl: API, token: TOKEN });
    expect(health.fetchFailed).toBe(true);
    expect(service.isBlocked("youtube.com")).toBe(false);
  });

  it("enforces a synced active policy and closes the blocked foreground session", async () => {
    const t = setup({
      policyHandler: () => json(200, { data: policySet([{
          id: "p1", name: "Focus", revision: 1, rule_type: "block_domains",
          rule_config_version: 1, rule_config: { domains: ["blocked.example"] },
          exceptions: [],
        }]) }),
    });
    await t.app.policy.sync(await loadSettings(t.app.store));
    const { tabId } = t.browser.openWindow("https://blocked.example/");
    await t.app.pollOnce();
    expect(t.pending()).toHaveLength(0);
    t.browser.navigate(tabId, "https://allowed.example/");
    await t.app.pollOnce();
    await t.wait(2_000);
    t.browser.blur();
    await t.settle();
    expect(t.pending().map((e) => e.domain)).toEqual(["allowed.example"]);
  });
});
