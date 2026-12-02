/**
 * Cancel windows: an approval that waits a few minutes before the agent may
 * act, so a person can still cancel it. The API says `approved` with
 * `allowed: false` and the time it goes ahead in `acts_at`.
 */

import type { Decision } from "./types.js";

/**
 * Whether the request is approved but still in its cancel window. Read from
 * what the API says, not from this machine's clock: until the API itself
 * says `allowed`, the agent must not act.
 */
export function inCancelWindow(decision: Decision): boolean {
  return (
    decision.status === "approved" &&
    !decision.allowed &&
    !decision.paused &&
    typeof decision.acts_at === "string"
  );
}

/**
 * How long a request in its cancel window is worth waiting for. The API's
 * answer decides when the window is over, never this machine's clock, so a
 * readable window is waited out until the API says so (each check is a long
 * poll, and a window lasts a day at most); only the caller's own timeout
 * ends it sooner. A time that cannot be read is not waited for.
 */
export function windowEnds(decision: Decision): number {
  const at = Date.parse(decision.acts_at ?? "");
  return Number.isNaN(at) ? 0 : Number.POSITIVE_INFINITY;
}

/** The time it goes ahead, such as `14:32 UTC`. */
export function goesAheadAt(decision: Decision): string {
  const at = new Date(decision.acts_at ?? "");
  if (Number.isNaN(at.getTime())) {
    return "the end of its cancel window";
  }
  return `${at.toISOString().slice(11, 16)} UTC`;
}

/** A request in its cancel window, in a few words. */
export function describeWindow(decision: Decision): string {
  return `approved, but it goes ahead only at ${goesAheadAt(decision)}, after its cancel window, and a person can still cancel it until then`;
}

/**
 * A request the agent took back from its cancel window, still saying when
 * it would have gone ahead: the API's answer to a withdrawal no longer
 * carries `acts_at`, so it is kept from `before`.
 */
export function keptWindow(after: Decision, before: Decision): Decision {
  if (after.status !== "withdrawn" || !inCancelWindow(before)) {
    return after;
  }
  return { ...after, acts_at: after.acts_at ?? before.acts_at };
}

/** Whether the agent took this request back from its cancel window. */
export function withdrawnFromWindow(decision: Decision): boolean {
  return (
    decision.status === "withdrawn" && typeof decision.acts_at === "string"
  );
}

/** A request taken back from its window, in a few words. */
export function describeWithdrawn(decision: Decision): string {
  return `withdrawn: it would have gone ahead only at ${goesAheadAt(decision)}, after its cancel window, and the wait ended first, so it was taken back and nothing goes ahead`;
}
