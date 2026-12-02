/**
 * Checking a signed webhook from VariantGate before trusting it.
 *
 * Messages are signed the Standard Webhooks way (standardwebhooks.com):
 * HMAC-SHA256 over `{webhook-id}.{webhook-timestamp}.{body}`, keyed with the
 * bytes of the secret after `whsec_`, sent as `v1,<base64>` in
 * `webhook-signature`. It uses Web Crypto, so it runs on Node 20+, Deno,
 * Bun and edge runtimes alike.
 *
 * A webhook is a notification, never a permission. Before an agent acts on
 * one, it reads its request (`ApprovalClient.check`) and acts only when
 * `allowed` is true: that read also applies an emergency stop that came
 * after the decision.
 */

/** How far a message's timestamp may be from now, in seconds. */
export const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

const SECRET_PREFIX = "whsec_";
const MS_PER_SECOND = 1000;
const WHOLE_NUMBER = /^\d+$/u;

/** What a request event says. The fields have the API's names. */
export interface WebhookRequestData {
  action: string;
  agent: string;
  amount: string | null;
  approved_amount: string | null;
  approved_summary: string | null;
  by_rule: boolean;
  changed: boolean;
  created_at: string;
  currency: string | null;
  decided_at: string | null;
  decided_by: string | null;
  decision_note: string | null;
  expires_at: string;
  key_name: string | null;
  outcome: "succeeded" | "failed" | null;
  outcome_note: string | null;
  request_id: string;
  rule_id: string | null;
  status: "pending" | "approved" | "denied" | "expired" | "withdrawn";
  summary: string;
  /** The request in the inbox, when the server knows the website's address. */
  url?: string;
}

/** One event, as checked and parsed by `verifyWebhook`. */
export type WebhookEvent =
  | {
      data: WebhookRequestData;
      id: string;
      timestamp: string;
      type:
        | "request.waiting"
        | "request.approved"
        | "request.denied"
        | "request.expired"
        | "request.withdrawn"
        | "request.outcome";
      workspace_id: string;
    }
  | {
      data: { endpoint_id: string; message: string };
      id: string;
      timestamp: string;
      type: "webhook.test";
      workspace_id: string;
    };

/** The message did not come from VariantGate, or not recently. */
export class WebhookVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookVerificationError";
  }
}

/** Request headers: a `Headers`, or a plain object such as Node's. */
export type WebhookHeaders =
  | Headers
  | Record<string, string | string[] | undefined>;

export interface VerifyWebhookOptions {
  /** The clock in milliseconds, for tests. Defaults to `Date.now`. */
  now?: () => number;
  /** Defaults to five minutes. */
  toleranceSeconds?: number;
}

function header(headers: WebhookHeaders, name: string): string {
  let value: string | string[] | null | undefined;
  if (headers instanceof Headers) {
    value = headers.get(name);
  } else {
    const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
    value = key === undefined ? undefined : headers[key];
  }
  const text = Array.isArray(value) ? value.join(" ") : value;
  if (!text) {
    throw new WebhookVerificationError(`the ${name} header is missing`);
  }
  return text;
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> | null {
  try {
    return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

function signingKey(secret: string): Promise<CryptoKey> {
  const raw = secret.startsWith(SECRET_PREFIX)
    ? fromBase64(secret.slice(SECRET_PREFIX.length))
    : null;
  if (!raw || raw.length === 0) {
    throw new WebhookVerificationError(
      "the secret is not a signing secret (whsec_…)"
    );
  }
  const algorithm = { hash: "SHA-256", name: "HMAC" };
  return crypto.subtle.importKey("raw", raw, algorithm, false, ["verify"]);
}

function checkTime(timestamp: string, options: VerifyWebhookOptions): void {
  if (!WHOLE_NUMBER.test(timestamp)) {
    throw new WebhookVerificationError("the webhook-timestamp is not a time");
  }
  const now = (options.now ?? Date.now)() / MS_PER_SECOND;
  const tolerance = options.toleranceSeconds ?? WEBHOOK_TOLERANCE_SECONDS;
  if (Math.abs(now - Number(timestamp)) > tolerance) {
    throw new WebhookVerificationError(
      "the webhook-timestamp is too far from now"
    );
  }
}

/**
 * Checks that `body` was signed with `secret` within the last five minutes,
 * and returns the event it holds. Pass the body exactly as it arrived,
 * before any JSON parsing. Throws `WebhookVerificationError` otherwise.
 * Signatures are compared in constant time by Web Crypto's `verify`.
 */
export async function verifyWebhook(
  secret: string,
  headers: WebhookHeaders,
  body: string | Uint8Array,
  options: VerifyWebhookOptions = {}
): Promise<WebhookEvent> {
  const id = header(headers, "webhook-id");
  const timestamp = header(headers, "webhook-timestamp");
  const signatures = header(headers, "webhook-signature");
  checkTime(timestamp, options);
  const key = await signingKey(secret);
  const bytes =
    typeof body === "string" ? new TextEncoder().encode(body) : body;
  const prefix = new TextEncoder().encode(`${id}.${timestamp}.`);
  const signed = new Uint8Array(prefix.length + bytes.length);
  signed.set(prefix);
  signed.set(bytes, prefix.length);
  const checks = signatures.split(" ").map((entry) => {
    const [version, encoded = ""] = entry.split(",", 2);
    const signature = version === "v1" ? fromBase64(encoded) : null;
    return signature
      ? crypto.subtle.verify("HMAC", key, signature, signed)
      : Promise.resolve(false);
  });
  if ((await Promise.all(checks)).includes(true)) {
    return JSON.parse(new TextDecoder().decode(bytes)) as WebhookEvent;
  }
  throw new WebhookVerificationError("no signature matches the message");
}
