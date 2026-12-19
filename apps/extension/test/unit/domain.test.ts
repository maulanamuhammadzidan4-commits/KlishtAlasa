import { describe, expect, it } from "vitest";
import { domainFromUrl, normalizeHostname } from "../../src/core/domain";

describe("domain normalization", () => {
  it("10. reduces URLs to a consistent lowercase hostname (no protocol, path, query, fragment, port, credentials)", () => {
    const cases: [string, string][] = [
      ["https://Example.COM/", "example.com"],
      ["http://example.com", "example.com"],
      ["https://example.com/a/b/c?x=1&y=2#frag", "example.com"],
      ["https://user:pass@example.com:8443/secret?token=1", "example.com"],
      ["HTTPS://EXAMPLE.org:443/Path", "example.org"],
      ["https://example.com./", "example.com"], // trailing dot
      ["https://日本語.jp/ページ", "xn--wgv71a119e.jp"], // IDN -> punycode
      ["https://münchen.example.de/", "xn--mnchen-3ya.example.de"],
    ];
    for (const [url, expected] of cases) expect(domainFromUrl(url), url).toBe(expected);
  });

  it("11. keeps subdomains (including www., like the backend) and multi-part suffixes", () => {
    expect(domainFromUrl("https://www.example.com/")).toBe("www.example.com");
    expect(domainFromUrl("https://mail.google.com/mail/u/0/")).toBe("mail.google.com");
    expect(domainFromUrl("https://a.b.c.example.co.uk/")).toBe("a.b.c.example.co.uk");
    expect(domainFromUrl("https://www.example.com/")).not.toBe(domainFromUrl("https://example.com/"));
  });

  it("12. rejects browser-internal pages and non-web schemes", () => {
    const rejected = [
      "chrome://settings", "chrome://newtab/", "chrome-extension://abcdefghijklmnop/options.html",
      "about:blank", "about:preferences", "about:newtab", "moz-extension://1234/options.html",
      "edge://settings", "brave://settings", "view-source:https://example.com/", "file:///home/user/a.txt",
      "data:text/html,<h1>x</h1>", "javascript:alert(1)", "blob:https://example.com/uuid",
      "ftp://example.com/", "devtools://devtools/bundled/inspector.html", "resource://gre/modules/",
    ];
    for (const url of rejected) expect(domainFromUrl(url), url).toBeNull();
  });

  it("rejects hosts the backend would reject (a 422 would reject a whole batch)", () => {
    const rejected = [
      "http://localhost/", "http://localhost:3000/", "http://intranet/", // single label
      "http://127.0.0.1:8000/", "http://192.168.1.10/", "http://[::1]/", "http://[2001:db8::1]:8080/",
      "http://0x7f.1/", "http://2130706433/", // IPv4 in alternative notations
      "https://-bad.example.com/", "https://bad-.example.com/", "https://a_b.example.com/",
      `https://${"a".repeat(64)}.example.com/`, // label > 63
    ];
    for (const url of rejected) expect(domainFromUrl(url), url).toBeNull();
  });

  it("handles garbage input safely", () => {
    for (const input of [null, undefined, "", " ", "not a url", "http://", "://example.com", "https://exa mple.com/"]) {
      expect(domainFromUrl(input as string | null | undefined), String(input)).toBeNull();
    }
  });

  it("normalizeHostname validates bare hostnames", () => {
    expect(normalizeHostname("Example.COM.")).toBe("example.com");
    expect(normalizeHostname("example")).toBeNull();
    expect(normalizeHostname("a.b.123")).toBeNull();
    expect(normalizeHostname("")).toBeNull();
    expect(normalizeHostname(`${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.${"e".repeat(20)}`)).toBeNull(); // > 253
  });
});
