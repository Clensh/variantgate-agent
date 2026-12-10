/**
 * The few VariantGate API calls the plugin makes, with an agent key. The key
 * can ask and read its own requests; it can never approve anything.
 */

const TRAILING_SLASHES = /\/+$/u;
const HTTP_TIMEOUT_MS = 45_000;

/** A failed call, with the API's own message when it sent one. */
export class ApiError extends Error {}

export class Client {
  /**
   * @param {{ apiUrl: string, key: string, agent: string, fetch?: typeof fetch }} options
   */
  constructor(options) {
    this.apiUrl = options.apiUrl.replace(TRAILING_SLASHES, "");
    this.key = options.key;
    this.agent = options.agent;
    const send = options.fetch;
    this.send = (url, init) => (send ?? fetch)(url, init);
  }

  /** Asks a person, waiting up to `wait` seconds for the answer. */
  ask(request, wait, ttl) {
    return this.call("POST", "/v1/requests", {
      ...request,
      agent: this.agent,
      ttl_seconds: ttl,
      wait_seconds: wait,
    });
  }

  /** Reads a request, waiting up to `wait` seconds for a decision. */
  check(id, wait) {
    const query = wait > 0 ? `?wait_seconds=${wait}` : "";
    return this.call("GET", `/v1/requests/${encodeURIComponent(id)}${query}`);
  }

  /** Says how an approved action went. */
  reportOutcome(id, outcome, note) {
    const path = `/v1/requests/${encodeURIComponent(id)}/outcome`;
    return this.call("POST", path, { note, outcome });
  }

  async call(method, path, body) {
    const response = await this.send(`${this.apiUrl}${path}`, {
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        authorization: `Bearer ${this.key}`,
        "content-type": "application/json",
      },
      method,
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    const json = await response.json().catch(() => null);
    if (!response.ok) {
      const said =
        json?.error?.message ?? `the API answered ${response.status}`;
      throw new ApiError(said);
    }
    if (!json || typeof json !== "object") {
      throw new ApiError("the API sent no decision");
    }
    return json;
  }
}
