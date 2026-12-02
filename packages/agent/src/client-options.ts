/** The options an `ApprovalClient` and its waiting calls take. */

export interface ClientOptions {
  /** The name requests are made under unless one says otherwise. */
  agent?: string;
  /** The API's address, such as `https://api.example.com`. */
  apiUrl: string;
  /** The `fetch` to use. Defaults to the global one. */
  fetch?: typeof fetch;
  /** The agent key, `gl_…`. Keep it secret. */
  key: string;
  /** The clock, for tests. */
  now?: () => number;
  /**
   * The run every request belongs to unless one says otherwise: one id for
   * one agent session, such as a CI job. A person can stop a run; asking in
   * it then throws `RunStoppedError`.
   */
  run?: string;
}

export interface WaitOptions {
  /**
   * Give up after this many milliseconds. Defaults to the request's expiry,
   * or for an approval in a cancel window, to shortly after it ends.
   */
  timeoutMs?: number;
}

export interface GuardOptions extends WaitOptions {
  /**
   * Run `act` even when the person approved a changed version. `act` must
   * then do only `decision.approved_summary`, for at most
   * `decision.approved_amount`. Off by default, so code that can only do
   * what it asked never does more than was approved.
   */
  acceptChanges?: boolean;
}
