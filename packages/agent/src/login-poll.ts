/**
 * Waiting for a login to be decided. The approved answer comes only once,
 * so a lost connection, a server error or a busy API is asked again, more
 * slowly each time, rather than ending the login and losing the key.
 *
 * This computer's clock may differ from the API's, so the API's expiry is
 * never compared with it: how long the login has left is worked out once,
 * at the start, and the API's own `expired` answer settles the rest.
 */

import type { Io } from "./cli.js";
import { messageOf } from "./client.js";
import {
  BusyError,
  type Collected,
  collectLogin,
  type StartedLogin,
} from "./device-login.js";
import { ApprovalApiError } from "./errors.js";

/** Why a login ended without a key. */
export type Ended = "denied" | "expired" | "gone" | "lost" | "no-keys";
type Approved = Extract<Collected, { status: "approved" }>;
/** What the login came to: the new key, or why there is none. */
export type Ending = Approved | { status: Ended };

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
/** The fastest the command ever asks, whatever the API says. */
const MIN_INTERVAL_MS = MS_PER_SECOND;
/** How often it asks when the API does not say. */
const DEFAULT_INTERVAL_MS = 3 * MS_PER_SECOND;
/** The slowest it asks again after a failure, unless the API says to wait longer. */
const MAX_BACKOFF_MS = 30 * MS_PER_SECOND;
/** How long a login is waited for when the API does not say. */
const DEFAULT_LIFETIME_MS = 10 * MS_PER_MINUTE;
const MIN_LIFETIME_MS = MS_PER_MINUTE;
const MAX_LIFETIME_MS = 15 * MS_PER_MINUTE;
const SERVER_ERROR = 500;
const NOT_FOUND = 404;
/** The code the API sends with its own 404, as opposed to a missing route. */
const NOT_FOUND_CODE = "not_found";

/** The refusals that end a login, by HTTP status. */
const REFUSALS = new Map<number, Ended>([
  [402, "no-keys"],
  [NOT_FOUND, "gone"],
]);

/** A failure worth asking again after, and how long the API asked to wait. */
interface Retry {
  afterMs: number | undefined;
  why: string;
}

/**
 * When to stop waiting, on this computer's clock: `startedAt` plus the
 * seconds the API says the login has left, kept between 1 and 15 minutes,
 * or 10 minutes if it does not say. The API's `expires_at` is never used:
 * the two clocks may differ by any amount.
 */
export function localDeadline(startedAt: number, expiresIn: unknown): number {
  if (
    !(
      typeof expiresIn === "number" &&
      Number.isFinite(expiresIn) &&
      expiresIn > 0
    )
  ) {
    return startedAt + DEFAULT_LIFETIME_MS;
  }
  const left = expiresIn * MS_PER_SECOND;
  return startedAt + Math.min(MAX_LIFETIME_MS, Math.max(MIN_LIFETIME_MS, left));
}

/** How long to wait between checks: what the API says, but at least a second. */
export function intervalMs(seconds: unknown): number {
  return typeof seconds === "number" && Number.isFinite(seconds)
    ? Math.max(MIN_INTERVAL_MS, seconds * MS_PER_SECOND)
    : DEFAULT_INTERVAL_MS;
}

/**
 * Asks every interval until the login is decided or its time is up. A 404
 * right after a failed check may mean the failed one carried the key, so
 * it is reported as possibly lost rather than as an unknown login.
 */
export function poll(
  io: Io,
  apiUrl: string,
  started: StartedLogin
): Promise<Ending> {
  const interval = intervalMs(started.interval_seconds);
  const deadline = localDeadline(io.now(), started.expires_in_seconds);
  const next = async (delay: number, failures: number): Promise<Ending> => {
    await io.wait(Math.max(0, Math.min(delay, deadline - io.now())));
    if (io.now() >= deadline) {
      return { status: "expired" };
    }
    const step = await attempt(io, apiUrl, started.device_code);
    if (step === "pending") {
      return next(interval, 0);
    }
    if ("why" in step) {
      const backoff = Math.min(MAX_BACKOFF_MS, interval * 2 ** failures);
      const after = Math.max(backoff, step.afterMs ?? 0);
      io.stderr(
        `Could not check the login (${step.why}). Asking again in ${Math.ceil(after / MS_PER_SECOND)} s.`
      );
      return next(after, failures + 1);
    }
    return step.status === "gone" && failures > 0 ? { status: "lost" } : step;
  };
  return next(interval, 0);
}

/** The login once it is decided, `"pending"` while it is not, or a failure to retry. */
async function attempt(
  io: Io,
  apiUrl: string,
  deviceCode: string
): Promise<Ending | "pending" | Retry> {
  let collected: Collected;
  try {
    collected = await collectLogin(io.fetch, apiUrl, deviceCode);
  } catch (error) {
    return failed(error);
  }
  // An answer that is not the API's, such as a proxy's page, is asked again.
  if (!understood(collected)) {
    return { afterMs: undefined, why: "the answer was not understood" };
  }
  switch (collected.status) {
    case "pending":
      return "pending";
    case "approved":
    case "denied":
    case "expired":
      return collected as Ending;
    default:
      return { status: "gone" };
  }
}

/** Whether `answer` is one the API sends: a status, and a key with an approval. */
function understood(answer: unknown): answer is Collected {
  if (typeof answer !== "object" || answer === null) {
    return false;
  }
  const { secret, status } = answer as { secret?: unknown; status?: unknown };
  return (
    typeof status === "string" &&
    (status !== "approved" || typeof secret === "string")
  );
}

/**
 * What a failed check means: no answer, a server error, a busy API or a
 * 404 that is not the API's own (an older instance during a deploy) is
 * tried again; 402 and the API's `not_found` end the login; any other
 * refusal is thrown.
 */
function failed(error: unknown): Ending | Retry {
  const status = error instanceof ApprovalApiError ? error.status : 0;
  const ended = REFUSALS.get(status);
  const ours =
    status !== NOT_FOUND || (error as ApprovalApiError).code === NOT_FOUND_CODE;
  if (ended && ours) {
    return { status: ended };
  }
  if (error instanceof BusyError) {
    return { afterMs: error.retryAfterMs, why: error.message };
  }
  if (status === 0 || status === NOT_FOUND || status >= SERVER_ERROR) {
    return { afterMs: undefined, why: messageOf(error) };
  }
  throw error;
}
