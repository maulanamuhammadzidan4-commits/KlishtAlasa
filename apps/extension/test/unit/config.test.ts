import { describe, expect, it } from "vitest";
import {
  DEFAULT_API_BASE_URL, SETTINGS_KEY, isValidToken, loadSettings, normalizeApiBaseUrl,
} from "../../src/core/config";
import { FakeBrowser } from "../helpers/fakes";
import { createLocalStore } from "../../src/browser/storage";

describe("settings", () => {
  it("default endpoint is the local backend", () => {
    expect(DEFAULT_API_BASE_URL).toBe("http://127.0.0.1:8000/api/v1");
    expect(normalizeApiBaseUrl(DEFAULT_API_BASE_URL)).toBe(DEFAULT_API_BASE_URL);
  });

  it("accepts only loopback hosts, without credentials, query or fragment", () => {
    expect(normalizeApiBaseUrl("http://localhost:9000/api/v1/")).toBe("http://localhost:9000/api/v1");
    expect(normalizeApiBaseUrl("http://127.0.0.1:8000")).toBe("http://127.0.0.1:8000");
    for (const bad of [
      "https://evil.example/api/v1", "http://192.168.1.5:8000/api/v1", "http://0.0.0.0:8000",
      "http://127.0.0.1.evil.example/", "http://user:pw@127.0.0.1:8000/", "http://127.0.0.1:8000/?x=1",
      "ftp://127.0.0.1/", "not a url", "",
    ]) {
      expect(normalizeApiBaseUrl(bad), bad).toBeNull();
    }
  });

  it("token must be header-safe and at least 32 characters", () => {
    expect(isValidToken("x".repeat(32))).toBe(true);
    expect(isValidToken("x".repeat(31))).toBe(false);
    expect(isValidToken(`${"x".repeat(31)} `)).toBe(false);
    expect(isValidToken(`${"x".repeat(31)}\n`)).toBe(false);
    expect(isValidToken(`${"x".repeat(31)}é`)).toBe(false);
  });

  it("loadSettings returns null for missing or unsafe stored values (token is never sent to a non-local host)", async () => {
    const b = new FakeBrowser();
    const store = createLocalStore(b.api);
    expect(await loadSettings(store)).toBeNull();
    b.disk[SETTINGS_KEY] = { apiBaseUrl: "https://evil.example/api/v1", token: "x".repeat(40) };
    expect(await loadSettings(store)).toBeNull();
    b.disk[SETTINGS_KEY] = { apiBaseUrl: DEFAULT_API_BASE_URL, token: "short" };
    expect(await loadSettings(store)).toBeNull();
    b.disk[SETTINGS_KEY] = { apiBaseUrl: DEFAULT_API_BASE_URL, token: "x".repeat(40) };
    expect(await loadSettings(store)).toEqual({ apiBaseUrl: DEFAULT_API_BASE_URL, token: "x".repeat(40) });
  });
});
