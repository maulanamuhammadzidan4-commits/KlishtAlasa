import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiClientError, apiRequest } from "@/lib/api-client";
import { clampPageOffset } from "@/lib/pagination";

describe("apiRequest and pagination helpers", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("wraps network fetch failures in ApiClientError", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(apiRequest("/goals")).rejects.toMatchObject({
      name: "ApiClientError",
      status: 0,
      code: "NETWORK_ERROR",
    });
  });

  it("handles malformed JSON bodies on HTTP error responses without throwing SyntaxError", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("not-json", {
        status: 502,
        statusText: "Bad Gateway",
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(apiRequest("/goals")).rejects.toBeInstanceOf(ApiClientError);
  });

  it("clamps pagination offset safely across boundary conditions", () => {
    expect(clampPageOffset(20, 20, 20)).toBe(0);
    expect(clampPageOffset(40, 20, 40)).toBe(20);
    expect(clampPageOffset(20, 20, 21)).toBe(20);
    expect(clampPageOffset(20, 20, 0)).toBe(0);
    expect(clampPageOffset(0, 20, 0)).toBe(0);
  });
});
