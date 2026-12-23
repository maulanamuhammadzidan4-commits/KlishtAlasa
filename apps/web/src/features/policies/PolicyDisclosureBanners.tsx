import { Info, ShieldAlert } from "lucide-react";

import { OUT_OF_SCOPE_GAMES } from "@/features/policies/labels";

/**
 * Discloses that the backend cannot confirm whether the browser extension has
 * synced or is currently enforcing active policies.
 */
export function PolicyDeliveryBanner() {
  return (
    <div
      role="status"
      aria-label="Policy extension delivery disclosure"
      className="flex items-start gap-2 rounded-lg border bg-muted/40 px-3.5 py-2 text-xs text-muted-foreground"
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0" />
      <span>
        <strong>Active</strong> means approved and offered to the browser
        extension — the backend cannot confirm whether the extension has synced
        or is enforcing rules.
      </span>
    </div>
  );
}

/**
 * Permanent M5 disclosure covering browser-only scope, bypassability,
 * approval requirement, deferred schedules, and out-of-scope games.
 */
export function BrowserLimitsDisclosure() {
  return (
    <section
      aria-label="Browser enforcement limits and disclosures"
      className="flex items-start gap-2.5 rounded-lg border bg-card px-3.5 py-2.5 text-[11px] text-muted-foreground shadow-xs"
    >
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-foreground" />
      <div className="space-y-1">
        <p className="font-medium text-foreground">
          Browser-only restrictions &amp; user authority
        </p>
        <p>
          All policy activation requires explicit user approval.{" "}
          <strong>Draft</strong> policies (including any AI-created policy) are{" "}
          <strong>never enforced</strong> in any supervision mode. Changing a
          rule on an active or paused policy returns it to draft until approved
          again. Schedules are deferred.
        </p>
        <p>
          Restrictions apply only to supported browser domains and can be
          bypassed by disabling or removing the extension, or using another
          browser, profile, or native app. Out of scope for blocking:{" "}
          <span className="font-medium text-foreground">
            {OUT_OF_SCOPE_GAMES.join(", ")}
          </span>
          .
        </p>
      </div>
    </section>
  );
}
