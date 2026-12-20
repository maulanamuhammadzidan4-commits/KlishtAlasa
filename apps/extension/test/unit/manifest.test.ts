/** The shipped manifests are part of the security/privacy surface: assert them after a real build. */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const root = join(__dirname, "../..");
const load = (target: string) =>
  JSON.parse(readFileSync(join(root, "dist", target, "manifest.json"), "utf8")) as Record<string, any>;

beforeAll(() => {
  execFileSync("node", ["scripts/build.mjs"], { cwd: root, stdio: "pipe" });
});

describe.each(["chrome", "firefox"])("%s manifest", (target) => {
  it("requests only the minimum permissions, loopback hosts only, no page access", () => {
    const m = load(target);
    expect(m.manifest_version).toBe(3);
    expect([...m.permissions].sort()).toEqual(["alarms", "storage", "tabs"]); // no unlimitedStorage, no <all_urls>
    expect([...m.host_permissions].sort()).toEqual(["http://127.0.0.1/*", "http://localhost/*"]);
    expect(m.content_scripts).toBeUndefined(); // nothing runs inside web pages
    expect(m.web_accessible_resources).toBeUndefined();
    expect(m.optional_permissions).toBeUndefined();
    expect(m.incognito).toBe("not_allowed");
  });

  it("ships the files it references", () => {
    const m = load(target);
    const dir = join(root, "dist", target);
    expect(existsSync(join(dir, m.options_ui.page))).toBe(true);
    expect(existsSync(join(dir, "options.js"))).toBe(true);
    const bg = target === "chrome" ? [m.background.service_worker] : m.background.scripts;
    for (const f of bg) expect(existsSync(join(dir, f))).toBe(true);
    expect(m.action.default_title).toBeTruthy(); // toolbar badge for storage problems
  });
});

describe("browser-specific manifest parts", () => {
  it("Chrome uses a service worker and a stable development key", () => {
    const m = load("chrome");
    expect(m.background).toEqual({ service_worker: "background.js" });
    expect(m.minimum_chrome_version).toBe("120");
    expect(m.key).toMatch(/^[A-Za-z0-9+/=]+$/);
    expect(m.browser_specific_settings).toBeUndefined();
  });

  it("Firefox uses an event page and declares an add-on id, never a moz-extension UUID", () => {
    const m = load("firefox");
    expect(m.background).toEqual({ scripts: ["background.js"] });
    expect(m.background.service_worker).toBeUndefined();
    expect(m.key).toBeUndefined();
    const gecko = m.browser_specific_settings.gecko;
    expect(gecko.id).toBe("activity-monitor@klishtalasa.local"); // the add-on ID, NOT the per-profile UUID
    expect(Number.parseInt(gecko.strict_min_version, 10)).toBeGreaterThanOrEqual(128);
    expect(gecko.data_collection_permissions).toEqual({ required: ["browsingActivity"] });
    expect(JSON.stringify(m)).not.toMatch(/moz-extension:\/\//); // the UUID must never be hardcoded
  });
});
