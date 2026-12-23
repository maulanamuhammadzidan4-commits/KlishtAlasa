/**
 * Storage health: what the user can be told when browser storage is the limit.
 * Pure function so thresholds and wording are unit-tested.
 *
 * Nothing here deletes anything. The extension never drops a valid event to
 * make room; it reports the situation instead.
 */

import type { DeliveryState } from "./delivery";
import { QUEUE_WARN_EVENTS } from "./queue";
import type { TrackerHealth } from "./tracker";
import type { PolicyHealth } from "./policy";

export type HealthLevel = "ok" | "warning" | "error";

export interface HealthInput {
  tracker: TrackerHealth;
  delivery: DeliveryState | null;
  /** Events waiting for delivery; null when storage could not be read. */
  pendingEvents: number | null;
  /** Events the server permanently rejected (kept locally). */
  deadEvents: number | null;
  bytesInUse: number | null; // null where the browser cannot report it
  quotaBytes: number | null;
  /** Error from reading storage while collecting this report. */
  storageReadError: string | null;
  policy?: PolicyHealth;
}

export interface HealthReport extends HealthInput {
  level: HealthLevel;
  /** Human-readable problems, most severe first. Never contains event content. */
  issues: string[];
}

export const QUOTA_WARN_RATIO = 0.8;
export const QUOTA_ERROR_RATIO = 0.95;

export function assessHealth(input: HealthInput): HealthReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const { tracker } = input;

  if (input.policy?.stale) {
    warnings.push(input.policy.message ?? "Policy synchronization failed.");
  }
  if (input.policy?.cacheWriteFailed) {
    warnings.push(input.policy.message ?? "The policy cache could not be saved.");
  }

  if (tracker.paused) {
    errors.push(
      "Tracking is PAUSED: browser storage keeps failing and the in-memory backlog is full. " +
        "No activity is being recorded until storage works again. Nothing already recorded was deleted.",
    );
  }
  if (tracker.writeError !== null) {
    errors.push(
      `Cannot save activity to browser storage (${tracker.writeError}). ` +
        `${tracker.unpersistedEvents} finished session(s) are held in memory only and are lost if the browser or this background page stops. ` +
        "Retrying automatically.",
    );
  }
  if (tracker.readError !== null) {
    errors.push(`Tracking could not read browser storage (${tracker.readError}).`);
  }
  if (input.storageReadError !== null) {
    errors.push(`The event queue could not be read (${input.storageReadError}).`);
  }
  if (input.delivery?.lastResult === "storage") {
    errors.push("The last delivery attempt failed because the local event queue could not be updated. Confirmed events stay queued and are re-sent later (the server ignores duplicates).");
  }

  if (input.bytesInUse !== null && input.quotaBytes !== null && input.quotaBytes > 0) {
    const ratio = input.bytesInUse / input.quotaBytes;
    const pct = Math.round(ratio * 100);
    if (ratio >= QUOTA_ERROR_RATIO) {
      errors.push(`Browser storage is ${pct}% full. New activity may fail to save. Deliver the queue to the backend to free space.`);
    } else if (ratio >= QUOTA_WARN_RATIO) {
      warnings.push(`Browser storage is ${pct}% full. Events are never deleted automatically; deliver the queue to the backend to free space.`);
    }
  }
  if (input.pendingEvents !== null && input.pendingEvents >= QUEUE_WARN_EVENTS) {
    warnings.push(
      `${input.pendingEvents} events are waiting for delivery. Nothing is deleted, but browser storage is finite: check the backend connection.`,
    );
  }
  if (input.deadEvents !== null && input.deadEvents > 0) {
    warnings.push(`${input.deadEvents} event(s) were permanently rejected by the backend or are unreadable. They are kept locally, are not retried and are never deleted automatically.`);
  }

  const issues = [...errors, ...warnings];
  const level: HealthLevel = errors.length > 0 ? "error" : warnings.length > 0 ? "warning" : "ok";
  return { ...input, level, issues };
}
