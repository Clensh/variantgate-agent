import { describe, expect, it } from "vitest";
import { decision, fakeApi } from "./test-support.js";
import type { MandateView } from "./types.js";

const ASK = {
  action: "refund.create",
  amount: "40",
  currency: "EUR",
  minutes: 60,
  run: "chat-81",
  summary: "Refund the damaged items in order 1042",
  total: "200",
  uses: 10,
};

function terms(granted: boolean): MandateView {
  return {
    granted,
    minutes: 60,
    total: "200.00",
    total_currency: "EUR",
    uses: 10,
  };
}

const GRANTED = decision({ mandate: terms(true), status: "approved" });
const DENIED = decision({ mandate: terms(false), status: "denied" });

describe("asking for a mandate", () => {
  it("sends the bounds as the request's mandate", async () => {
    const api = fakeApi([GRANTED]);

    await api.client.requestMandate(ASK);

    expect(api.calls[0]?.body).toMatchObject({
      amount: "40",
      mandate: { currency: "EUR", minutes: 60, total: "200", uses: 10 },
      run: "chat-81",
    });
  });

  it("sends the total in its own currency when one is given", async () => {
    const api = fakeApi([GRANTED]);

    await api.client.requestMandate({ ...ASK, totalCurrency: "USD" });

    expect(api.calls[0]?.body).toMatchObject({ mandate: { currency: "USD" } });
  });

  it("sends no currency for a mandate without a total", async () => {
    const api = fakeApi([GRANTED]);
    const { total: _, ...countOnly } = ASK;

    await api.client.requestMandate(countOnly);

    expect(api.calls[0]?.body?.mandate).toEqual({ minutes: 60, uses: 10 });
  });

  it("holds the call open while it waits for an owner", async () => {
    const api = fakeApi([GRANTED]);

    await api.client.requestMandate(ASK);

    expect(api.calls[0]?.body).toMatchObject({ wait_seconds: 30 });
  });

  it("is granted when an owner granted it", async () => {
    const api = fakeApi([GRANTED]);

    const answer = await api.client.requestMandate(ASK);

    expect(answer.granted).toBe(true);
  });

  it("is not granted when it was denied", async () => {
    const api = fakeApi([DENIED]);

    const answer = await api.client.requestMandate(ASK);

    expect(answer.granted).toBe(false);
  });

  it("is never granted by an approval that carries no mandate", async () => {
    const api = fakeApi([decision({ allowed: true, status: "approved" })]);

    const answer = await api.client.requestMandate(ASK);

    expect(answer.granted).toBe(false);
  });

  it("waits while the mandate is pending", async () => {
    const pending = decision({ mandate: terms(false) });
    const api = fakeApi([pending, GRANTED]);

    const answer = await api.client.requestMandate(ASK);

    expect(answer.granted).toBe(true);
    expect(api.calls).toHaveLength(2);
  });
});
