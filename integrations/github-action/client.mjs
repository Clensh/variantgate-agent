/**
 * The VariantGate API calls the action makes, with an agent key. The key can
 * ask, read and take back its own requests; it can never approve anything.
 */

const TRAILING_SLASHES = /\/+$/u;
const CALL_TIMEOUT_MS = 45_000;
const RETRY_DELAYS_MS = [2000, 4000, 8000, 16_000];

/** A call that failed for good, with the API's own message when it sent one. */
export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {boolean} final
   * @param {ErrorOptions} [options]
   */
  constructor(message, final, options) {
    super(message, options);
    this.final = final;
  }
}

/** Whether a status is worth asking again for: a busy or restarting API. */
const passing = (status) => status === 429 || status >= 500;

export class Client {
  /**
   * @param {{ apiUrl: string, key: string, fetch?: typeof fetch,
   *   sleep?: (ms: number) => Promise<void> }} options
   */
  constructor(options) {
    this.apiUrl = options.apiUrl.replace(TRAILING_SLASHES, "");
    this.key = options.key;
    this.fetch = options.fetch ?? ((url, init) => fetch(url, init));
    this.sleep =
      options.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
  }

  /** Asks a person, holding the call open up to `wait` seconds. */
  ask(body, wait) {
    return this.call("POST", "/v1/requests", { ...body, wait_seconds: wait });
  }

  /** Reads a request, holding the call open up to `wait` seconds. */
  check(id, wait) {
    const path = `/v1/requests/${encodeURIComponent(id)}?wait_seconds=${wait}`;
    return this.call("GET", path);
  }

  /** Takes back a request nobody has decided yet. */
  withdraw(id) {
    const path = `/v1/requests/${encodeURIComponent(id)}/withdraw`;
    return this.call("POST", path, {});
  }

  /**
   * One call, asked again a few times while the API is busy or out of reach.
   * A refusal (wrong key, bad input) is final at once.
   */
  async call(method, path, body, attempt = 0) {
    let failure;
    try {
      return await this.once(method, path, body);
    } catch (error) {
      failure = error;
    }
    const delay = RETRY_DELAYS_MS[attempt];
    if ((failure instanceof ApiError && failure.final) || delay === undefined) {
      throw failure;
    }
    await this.sleep(delay);
    return this.call(method, path, body, attempt + 1);
  }

  async once(method, path, body) {
    const response = await this.fetch(`${this.apiUrl}${path}`, {
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        authorization: `Bearer ${this.key}`,
        "content-type": "application/json",
        "user-agent": "variantgate-approval-action",
      },
      method,
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    const json = await response.json().catch(() => null);
    if (!response.ok) {
      const said =
        json?.error?.message ?? `the API answered ${response.status}`;
      throw new ApiError(said, !passing(response.status));
    }
    if (!json || typeof json !== "object" || typeof json.status !== "string") {
      throw new ApiError("the API sent no decision", false);
    }
    return json;
  }
}
