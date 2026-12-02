import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyWebhook, WebhookVerificationError } from "./webhook.js";

/** The Standard Webhooks spec's own example. */
const SPEC = {
  body: '{"test": 2432232314}',
  id: "msg_p5jXN8AQM9LWM0D4loKWxJek",
  secret: "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
  signature: "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
  timestamp: 1_614_265_330,
};
const AT_THE_TIME = { now: () => SPEC.timestamp * 1000 };

function headers(signature = SPEC.signature, timestamp = SPEC.timestamp) {
  return new Headers({
    "webhook-id": SPEC.id,
    "webhook-signature": signature,
    "webhook-timestamp": String(timestamp),
  });
}

/** A `v1` signature of `body`, as VariantGate makes one. */
function sign(secret: string, timestamp: number, body: string): string {
  const key = Buffer.from(secret.slice("whsec_".length), "base64");
  const mac = createHmac("sha256", key);
  return `v1,${mac.update(`${SPEC.id}.${timestamp}.${body}`).digest("base64")}`;
}

describe("verifyWebhook", () => {
  it("accepts the Standard Webhooks test vector and returns the event", async () => {
    const event = await verifyWebhook(
      SPEC.secret,
      headers(),
      SPEC.body,
      AT_THE_TIME
    );

    expect(event).toEqual({ test: 2_432_232_314 });
  });

  it("accepts the body as bytes, and Node's plain header object", async () => {
    const plain = {
      "Webhook-Id": SPEC.id,
      "Webhook-Signature": [SPEC.signature],
      "Webhook-Timestamp": String(SPEC.timestamp),
    };
    const bytes = new TextEncoder().encode(SPEC.body);

    await expect(
      verifyWebhook(SPEC.secret, plain, bytes, AT_THE_TIME)
    ).resolves.toBeTruthy();
  });

  it("accepts any one matching signature among several", async () => {
    const both = `v1,bm90IGl0 v2,other ${SPEC.signature}`;

    await expect(
      verifyWebhook(SPEC.secret, headers(both), SPEC.body, AT_THE_TIME)
    ).resolves.toBeTruthy();
  });

  it("refuses a body that was changed", async () => {
    const changed = '{"test": 2432232315}';

    await expect(
      verifyWebhook(SPEC.secret, headers(), changed, AT_THE_TIME)
    ).rejects.toThrow("no signature matches");
  });

  it("refuses a message signed with another secret", async () => {
    const other = "whsec_dGhpcyBpcyBhIGRpZmZlcmVudCBzZWNyZXQ=";

    await expect(
      verifyWebhook(other, headers(), SPEC.body, AT_THE_TIME)
    ).rejects.toThrow(WebhookVerificationError);
  });

  it("refuses a timestamp more than five minutes from now", async () => {
    const late = { now: () => (SPEC.timestamp + 301) * 1000 };

    await expect(
      verifyWebhook(SPEC.secret, headers(), SPEC.body, late)
    ).rejects.toThrow("too far from now");
  });

  it("refuses a timestamp from the future just the same", async () => {
    const future = SPEC.timestamp + 400;
    const signature = sign(SPEC.secret, future, SPEC.body);

    await expect(
      verifyWebhook(
        SPEC.secret,
        headers(signature, future),
        SPEC.body,
        AT_THE_TIME
      )
    ).rejects.toThrow("too far from now");
  });

  it("accepts a fresh message on today's clock", async () => {
    const now = Math.floor(Date.now() / 1000);
    const signature = sign(SPEC.secret, now, "{}");

    await expect(
      verifyWebhook(SPEC.secret, headers(signature, now), "{}")
    ).resolves.toEqual({});
  });

  it("refuses a message without its headers", async () => {
    await expect(
      verifyWebhook(SPEC.secret, {}, SPEC.body, AT_THE_TIME)
    ).rejects.toThrow("webhook-id header is missing");
  });

  it("refuses a timestamp that is not a number", async () => {
    const odd = new Headers({
      "webhook-id": SPEC.id,
      "webhook-signature": SPEC.signature,
      "webhook-timestamp": "soon",
    });

    await expect(
      verifyWebhook(SPEC.secret, odd, SPEC.body, AT_THE_TIME)
    ).rejects.toThrow("not a time");
  });

  it.each(["MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw", "whsec_", "whsec_!!"])(
    "refuses %s, which is not a signing secret",
    async (secret) => {
      await expect(
        verifyWebhook(secret, headers(), SPEC.body, AT_THE_TIME)
      ).rejects.toThrow("not a signing secret");
    }
  );

  it("ignores a signature that is not base64", async () => {
    await expect(
      verifyWebhook(SPEC.secret, headers("v1,!!"), SPEC.body, AT_THE_TIME)
    ).rejects.toThrow("no signature matches");
  });
});
