export const ACTIVITY_CONTEXT_OPTIONS: Array<{
  label: string;
  value: string;
  days: number | null;
}> = [
  { label: "Off", value: "", days: null },
  { label: "Last 7 days", value: "7", days: 7 },
  { label: "Last 14 days", value: "14", days: 14 },
  { label: "Last 30 days", value: "30", days: 30 },
];

const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/**
 * Defense-in-depth URL sanitizer: rejects javascript:, vbscript:, data:, file:,
 * and any other non-allowlisted scheme while keeping http(s), mailto, and safe
 * relative/fragment links.
 */
export function safeUrlTransform(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) {
    return "";
  }
  if (trimmed.startsWith("#")) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (ALLOWED_PROTOCOLS.has(parsed.protocol)) {
      return parsed.toString();
    }
    return "";
  } catch {
    // Reject anything that looks like a scheme (e.g. "javascript:alert(1)").
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
      return "";
    }
    return trimmed;
  }
}
