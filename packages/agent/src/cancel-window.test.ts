import { describe, expect, it } from "vitest";
import { describe as describeDecision, NotApprovedError } from "./errors.js";
import {
  APPROVED,
  CANCELLED,
  decision,
  fakeApi,
  HELD,
  refusal,
  WITHDRAWN,
} from "./test-support.js";

const MINUTE = 60 * 1000;

describe("waiting through a cancel window", () => {
  it("keeps checking an approval in its window until it is allowed", async () => {
    const api = fakeApi([HELD, APPROVED]);

    const result = await api.client.waitForDecision(HELD);

    expect(result.allowed).toBe(true);
    expect(api.calls).toHaveLength(2);
  });

  it("waits past the request's expiry, since an approval does not expire", async () => {
    const held = decision({ ...HELD, acts_at: "2026-11-13T10:20:00Z" });
    const api = fakeApi([APPROVED]);
    api.advance(16 * MINUTE);

    const result = await api.client.waitForDecision(held);

    expect(result.allowed).toBe(true);
    expect(api.calls[0]?.url).not.toContain("/withdraw");
  });

  it("withdraws an approval still in its window when the time is up", async () => {
    const api = fakeApi([WITHDRAWN]);

    const result = await api.client.waitForDecision(HELD, { timeoutMs: 0 });

    expect(result.status).toBe("withdrawn");
    expect(api.calls[0]?.url).toBe(
      "https://api.example.com/v1/requests/r1/withdraw"
    );
  });

  it("keeps when a withdrawn approval would have gone ahead", async () => {
    const api = fakeApi([WITHDRAWN]);

    const result = await api.client.waitForDecision(HELD, { timeoutMs: 0 });

    expect(describeDecision(result)).toContain(
      "would have gone ahead only at 10:10 UTC"
    );
  });

  it("reads the request again when its window ended before the withdrawal", async () => {
    const api = fakeApi([refusal("already_decided"), APPROVED]);

    const result = await api.client.waitForDecision(HELD, { timeoutMs: 0 });

    expect(result.allowed).toBe(true);
  });

  it("keeps asking the API after this machine's clock passes the window", async () => {
    const api = fakeApi([HELD, APPROVED]);
    api.advance(11 * MINUTE);

    const result = await api.client.waitForDecision(HELD);

    expect(result.allowed).toBe(true);
    expect(api.calls.map((call) => call.method)).toEqual(["GET", "GET"]);
  });

  it("withdraws it when the caller's own timeout ends inside the window", async () => {
    const api = fakeApi([WITHDRAWN]);

    const result = await api.client.waitForDecision(HELD, { timeoutMs: 0 });

    expect(result.allowed).toBe(false);
    expect(api.calls.map((call) => call.method)).toEqual(["POST"]);
  });

  it("ends the wait when a person cancels during the window", async () => {
    const api = fakeApi([CANCELLED]);

    const result = await api.client.waitForDecision(HELD);

    expect(result.status).toBe("denied");
    expect(api.calls).toHaveLength(1);
  });

  it("does not wait on an approval in its window while the agent is paused", async () => {
    const api = fakeApi([]);

    const result = await api.client.waitForDecision({ ...HELD, paused: true });

    expect(result.paused).toBe(true);
    expect(api.calls).toEqual([]);
  });
});

describe("guarding through a cancel window", () => {
  it("does not act on an approval still in its window", async () => {
    const api = fakeApi([HELD]);
    let acted = false;

    const failure = await api.client
      .guard(
        { action: "a", summary: "s" },
        () => {
          acted = true;
          return Promise.resolve();
        },
        { timeoutMs: 0 }
      )
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(NotApprovedError);
    expect(acted).toBe(false);
  });

  it("says it is not allowed yet, and when it goes ahead", () => {
    const error = new NotApprovedError(HELD);

    expect(error.message).toContain("Not allowed yet");
    expect(error.message).toContain("10:10 UTC");
  });
});

describe("describing a cancel window", () => {
  it("says a cancelled approval was cancelled, and by whom", () => {
    expect(describeDecision(CANCELLED)).toBe(
      "cancelled by bo@example.com during its cancel window"
    );
  });

  it("names the end of the window when its time cannot be read", () => {
    expect(describeDecision({ ...HELD, acts_at: "soon" })).toContain(
      "goes ahead only at the end of its cancel window"
    );
  });

  it("does not wait for a window whose time cannot be read, and withdraws it", async () => {
    const api = fakeApi([WITHDRAWN]);

    await api.client.waitForDecision({ ...HELD, acts_at: "soon" });

    expect(api.calls.map((call) => call.url)).toEqual([
      "https://api.example.com/v1/requests/r1/withdraw",
    ]);
  });

  it("leaves a withdrawal that did not come from a window as it is", async () => {
    const api = fakeApi([WITHDRAWN]);
    const pending = decision({ expires_at: "2026-11-13T10:00:00Z" });

    const result = await api.client.waitForDecision(pending);

    expect(result.acts_at).toBeNull();
  });
});
