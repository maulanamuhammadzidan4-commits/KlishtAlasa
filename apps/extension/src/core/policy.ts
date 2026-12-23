import type { KeyValueStore, Settings } from "./types";
import type { Clock } from "./types";
import { normalizeHostname } from "./domain";

export const POLICY_CACHE_KEY = "policy.cache";

export interface PolicyException {
  id: string;
  domain: string;
  expires_at: string;
}

export interface ActivePolicy {
  id: string;
  name: string;
  revision: number;
  rule_type: "block_domains";
  rule_config_version: number;
  rule_config: { domains: string[] };
  exceptions: PolicyException[];
}

export interface PolicySet {
  generated_at: string;
  snapshot: string;
  policies: ActivePolicy[];
  blocked_domains: string[];
}

export interface CachedPolicySet {
  set: PolicySet;
  syncedAtMs: number;
}

export interface PolicyHealth {
  synced: boolean;
  stale: boolean;
  lastSyncAtMs: number | null;
  activePolicies: number;
  message: string | null;
  fetchFailed: boolean;
  cacheReadFailed: boolean;
  cacheWriteFailed: boolean;
}

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function liveException(exception: PolicyException, host: string, atMs: number): boolean {
  const expiresAt = Date.parse(exception.expires_at);
  return Number.isFinite(expiresAt) && atMs < expiresAt && hostMatches(host, exception.domain);
}

export function isHostBlocked(set: PolicySet, host: string, atMs: number): boolean {
  return set.policies.some((policy) =>
    hostMatchesAny(host, policy.rule_config.domains)
      && !policy.exceptions.some((exception) => liveException(exception, host, atMs))
  );
}

function hostMatchesAny(host: string, domains: string[]): boolean {
  return domains.some((domain) => hostMatches(host, domain));
}

function isPolicySet(value: unknown): value is PolicySet {
  if (!value || typeof value !== "object") return false;
  const set = value as Partial<PolicySet>;
  if (typeof set.generated_at !== "string" || !Number.isFinite(Date.parse(set.generated_at))) return false;
  if (typeof set.snapshot !== "string" || !/^[0-9a-fA-F]{64}$/.test(set.snapshot)) return false;
  if (!Array.isArray(set.blocked_domains) || !set.blocked_domains.every((d) => typeof d === "string")) return false;
  if (!set.blocked_domains.every((d) => normalizeHostname(d) === d)) return false;
  if (!Array.isArray(set.policies)) return false;
  const policiesValid = set.policies.every((policy) => {
    if (!policy || typeof policy !== "object") return false;
    const p = policy as Partial<ActivePolicy>;
    if ("status" in p && (p as { status?: unknown }).status !== "active") return false;
    return typeof p.id === "string"
      && typeof p.name === "string"
      && typeof p.revision === "number" && Number.isInteger(p.revision) && p.revision >= 1
      && p.rule_type === "block_domains"
      && typeof p.rule_config_version === "number"
      && Number.isInteger(p.rule_config_version) && p.rule_config_version >= 1
      && !!p.rule_config
      && Array.isArray(p.rule_config.domains)
      && p.rule_config.domains.length >= 1
      && p.rule_config.domains.length <= 100
      && p.rule_config.domains.every((d) => typeof d === "string" && normalizeHostname(d) === d)
      && Array.isArray(p.exceptions)
      && p.exceptions.every((e) => !!e && typeof e.id === "string"
        && typeof e.domain === "string" && normalizeHostname(e.domain) === e.domain
        && typeof e.expires_at === "string" && Number.isFinite(Date.parse(e.expires_at)));
  });
  if (!policiesValid) return false;
  const union = [...new Set(set.policies.flatMap((policy) =>
    policy.rule_config.domains
  ))].sort();
  return JSON.stringify(set.blocked_domains) === JSON.stringify(union);
}

export class PolicyService {
  private cached: CachedPolicySet | null = null;
  private stale = false;
  private fetchFailed = false;
  private cacheReadFailed = false;
  private cacheWriteFailed = false;
  private unavailableReason: string | null = null;
  private loadPromise: Promise<void>;

  constructor(
    private readonly store: KeyValueStore,
    private readonly clock: Clock,
    private readonly fetchFn: typeof fetch,
  ) {
    this.loadPromise = this.loadCache();
  }

  async ready(): Promise<void> {
    await this.loadPromise;
  }

  private async loadCache(): Promise<void> {
    try {
      const raw = await this.store.get<CachedPolicySet>(POLICY_CACHE_KEY);
      if (raw && raw.set && isPolicySet(raw.set) && Number.isFinite(raw.syncedAtMs)) {
        this.cached = raw;
      }
    } catch {
      this.cacheReadFailed = true;
      this.stale = true;
      this.unavailableReason = "Policy cache could not be read from browser storage.";
    }
  }

  isBlocked(host: string): boolean {
    if (!this.cached) return false;
    return isHostBlocked(this.cached.set, host, this.clock.now());
  }

  getHealth(): PolicyHealth {
    let message = this.unavailableReason;
    if (this.fetchFailed) {
      message = this.cached
        ? "Policy sync failed: backend connection or response unavailable. Last successfully synchronized policies remain enforced and may be stale."
        : "Policy sync failed: backend connection or response unavailable. No policy cache is available.";
    } else if (this.cacheWriteFailed) {
      message = "Backend policy sync succeeded, but the policy cache could not be saved to browser storage.";
    } else if (this.cacheReadFailed) {
      message = "Policy cache could not be read from browser storage.";
    }
    return {
      synced: this.cached !== null,
      stale: this.stale,
      lastSyncAtMs: this.cached?.syncedAtMs ?? null,
      activePolicies: this.cached?.set.policies.length ?? 0,
      message,
      fetchFailed: this.fetchFailed,
      cacheReadFailed: this.cacheReadFailed,
      cacheWriteFailed: this.cacheWriteFailed,
    };
  }

  async sync(settings: Settings | null): Promise<PolicyHealth> {
    await this.ready();
    if (!settings) {
      this.stale = true;
      this.fetchFailed = false;
      this.cacheWriteFailed = false;
      this.unavailableReason = "Policy sync unavailable: backend settings or extension token are not configured.";
      return this.getHealth();
    }
    this.unavailableReason = null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await this.fetchFn(`${settings.apiBaseUrl}/extension/policies`, {
        method: "GET",
        headers: { Authorization: `Bearer ${settings.token}` },
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Policy sync failed with HTTP ${response.status}`);
      const body = await response.json() as { data?: unknown };
      if (!isPolicySet(body.data)) throw new Error("Policy sync returned an invalid response");
      this.cached = { set: body.data, syncedAtMs: this.clock.now() };
      this.fetchFailed = false;
      this.stale = false;
      try {
        await this.store.setMany({ [POLICY_CACHE_KEY]: this.cached });
        this.cacheWriteFailed = false;
        this.cacheReadFailed = false;
      } catch {
        this.cacheWriteFailed = true;
      }
    } catch (error) {
      this.fetchFailed = true;
      this.stale = true;
    } finally {
      clearTimeout(timer);
    }
    return this.getHealth();
  }
}
