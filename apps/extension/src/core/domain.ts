/**
 * Domain normalization. Mirrors the backend contract
 * (services/api/app/schemas/activity.py::normalize_domain) so the extension
 * never produces a value the API would reject (a 422 rejects the whole batch).
 *
 * Only the hostname is ever derived from a URL; path, query, fragment, port and
 * credentials are discarded here and never stored or transmitted.
 * `www.` is NOT stripped (the API does not strip it either).
 */

const LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** Validate an already-extracted hostname. Returns the normalized hostname or null. */
export function normalizeHostname(hostname: string): string | null {
  let host = hostname.trim().toLowerCase();
  if (host.endsWith(".")) host = host.slice(0, -1);
  if (host.length === 0 || host.length > 253) return null;
  const labels = host.split(".");
  if (labels.length < 2) return null; // single-label (localhost, intranet)
  if (!labels.every((label) => LABEL_RE.test(label))) return null; // also rejects "[::1]", "_", spaces
  const tld = labels[labels.length - 1] ?? "";
  if (/^\d+$/.test(tld)) return null; // IPv4 literal
  return host;
}

/**
 * Extract the tracked domain from a tab URL, or null when the page must not be
 * tracked: browser-internal pages (chrome://, about:, moz-extension://, ...),
 * non-web schemes (file:, data:, view-source:, ...), IP addresses, single-label
 * hosts and anything unparsable.
 */
export function domainFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  // URL#hostname is lowercase, punycode-encoded and excludes port and userinfo.
  return normalizeHostname(parsed.hostname);
}
