/**
 * The two calls `variantgate login` makes. Neither uses an agent key: the
 * device code, which only this computer holds, collects the new key once.
 */

import { ApprovalApiError } from "./errors.js";
import { refusal, unreachable } from "./http.js";

const TOO_MANY_REQUESTS = 429;
const MS_PER_SECOND = 1000;

/** The API is busy: ask again later, after `retryAfterMs` if it said. */
export class BusyError extends ApprovalApiError {
  readonly retryAfterMs: number | undefined;

  constructor(refused: ApprovalApiError, retryAfterMs: number | undefined) {
    super(refused.message, refused.code, refused.status, { cause: refused });
    this.name = "BusyError";
    this.retryAfterMs = retryAfterMs;
  }
}

/** A login the person can now approve in the browser. */
export interface StartedLogin {
  /** Secret: only this computer holds it. */
  device_code: string;
  /** On the API's clock; never compared with this computer's. */
  expires_at: string;
  /** How long the login has left, in seconds. Older APIs leave it out. */
  expires_in_seconds?: number;
  interval_seconds: number;
  user_code: string;
  /** The connect page with the code filled in, or `null` if the API has no website address. */
  verification_url: string | null;
}

/** Where the login stands. An approved one carries the new key, once. */
export type Collected =
  | { status: "pending" | "denied" | "expired" }
  | {
      key_id: string;
      secret: string;
      status: "approved";
      workspace_id: string;
      workspace_name: string;
    };

/** Starts a login for the computer called `name`. */
export function startLogin(
  send: typeof fetch,
  apiUrl: string,
  name: string
): Promise<StartedLogin> {
  return post(send, `${apiUrl}/v1/device-logins`, { name });
}

/** Asks whether the login has been decided, and collects the key if so. */
export function collectLogin(
  send: typeof fetch,
  apiUrl: string,
  deviceCode: string
): Promise<Collected> {
  return post(send, `${apiUrl}/v1/device-logins/token`, {
    device_code: deviceCode,
  });
}

async function post<T>(
  send: typeof fetch,
  url: string,
  body: unknown
): Promise<T> {
  let response: Response;
  try {
    response = await send(url, {
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
  } catch (error) {
    throw unreachable(error);
  }
  const json: unknown = await response.json().catch(() => null);
  if (response.status === TOO_MANY_REQUESTS) {
    const after = parseRetryAfter(response.headers.get("retry-after"));
    throw new BusyError(refusal(json, response.status), after);
  }
  if (!response.ok) {
    throw refusal(json, response.status);
  }
  return json as T;
}

/** A `Retry-After` in seconds, as milliseconds; a date or nonsense is ignored. */
function parseRetryAfter(header: string | null): number | undefined {
  const seconds = Number(header ?? "");
  return header && Number.isFinite(seconds) && seconds >= 0
    ? seconds * MS_PER_SECOND
    : undefined;
}
