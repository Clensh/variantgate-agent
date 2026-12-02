import { describe, expect, it } from "vitest";
import { ChangedApprovalError, NotApprovedError } from "./errors.js";
import {
  APPROVED,
  APPROVED_WITH_CHANGES,
  decision,
  fakeApi,
  refusal,
} from "./test-support.js";

const REQUEST = { action: "email.send", summary: "Send the invoice" };

describe("guard", () => {
  it("runs the action after an approval and reports success", async () => {
    const api = fakeApi([APPROVED, APPROVED]);

    const result = await api.client.guard(REQUEST, () =>
      Promise.resolve("message 4411")
    );

    expect(result).toBe("message 4411");
    expect(api.calls[1]?.body).toEqual({
      note: "message 4411",
      outcome: "succeeded",
    });
  });

  it("reports success without a note when the action returns no text", async () => {
    const api = fakeApi([APPROVED, APPROVED]);

    await api.client.guard(REQUEST, () => Promise.resolve(42));

    expect(api.calls[1]?.body).toEqual({ outcome: "succeeded" });
  });

  it("never runs the action without an approval", async () => {
    const api = fakeApi([decision({ status: "denied" })]);
    let ran = false;

    const failure = await api.client
      .guard(REQUEST, () => {
        ran = true;
        return Promise.resolve();
      })
      .catch((error: unknown) => error);

    expect(ran).toBe(false);
    expect(failure).toBeInstanceOf(NotApprovedError);
  });

  it("does not act on an approval with changes unless told it may", async () => {
    const api = fakeApi([APPROVED_WITH_CHANGES, APPROVED_WITH_CHANGES]);
    let ran = false;

    const failure = await api.client
      .guard(REQUEST, () => {
        ran = true;
        return Promise.resolve();
      })
      .catch((error: unknown) => error);

    expect(ran).toBe(false);
    expect(failure).toBeInstanceOf(ChangedApprovalError);
    expect(api.calls[1]?.body).toMatchObject({ outcome: "failed" });
  });

  it("names the approved version when it did nothing", async () => {
    const api = fakeApi([APPROVED_WITH_CHANGES, APPROVED_WITH_CHANGES]);

    const failure = await api.client
      .guard(REQUEST, () => Promise.resolve())
      .catch((error: unknown) => error);

    expect((failure as Error).message).toBe(
      'Approved only with changes, so nothing was done: "Send the invoice to Ada only", for at most 60.00 EUR.'
    );
  });

  it("hands the approved version to an action that accepts changes", async () => {
    const api = fakeApi([APPROVED_WITH_CHANGES, APPROVED_WITH_CHANGES]);

    const acted = await api.client.guard(
      REQUEST,
      (approved) => Promise.resolve(approved.approved_summary),
      { acceptChanges: true }
    );

    expect(acted).toBe("Send the invoice to Ada only");
  });

  it("does not act on an approval while agents are paused", async () => {
    const api = fakeApi([{ ...APPROVED, allowed: false, paused: true }]);

    const failure = await api.client
      .guard(REQUEST, () => Promise.resolve())
      .catch((error: unknown) => error);

    expect(String(failure)).toContain("every agent is paused");
  });

  it("names the one agent paused when only its key is", async () => {
    const paused = {
      ...APPROVED,
      allowed: false,
      pause: "agent" as const,
      paused: true,
    };
    const api = fakeApi([paused]);

    const failure = await api.client
      .guard(REQUEST, () => Promise.resolve())
      .catch((error: unknown) => error);

    expect(String(failure)).toContain("this agent is paused");
  });

  it("reports a failed action and passes the error on", async () => {
    const api = fakeApi([APPROVED, APPROVED]);

    const failure = await api.client
      .guard(REQUEST, () => Promise.reject(new Error("SMTP timeout")))
      .catch((error: unknown) => error);

    expect(String(failure)).toContain("SMTP timeout");
    expect(api.calls[1]?.body).toEqual({
      note: "SMTP timeout",
      outcome: "failed",
    });
  });

  it("never reports a failure when only reporting the success failed", async () => {
    const api = fakeApi([APPROVED, refusal("internal")], [200, 500]);

    const failure = await api.client
      .guard(REQUEST, () => Promise.resolve("sent"))
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: "internal" });
    expect(api.calls).toHaveLength(2);
  });

  it("throws the action's error even when its failure cannot be reported", async () => {
    const api = fakeApi([APPROVED, refusal("internal")], [200, 500]);

    const failure = await api.client
      .guard(REQUEST, () => Promise.reject(new Error("SMTP timeout")))
      .catch((error: unknown) => error);

    expect(String(failure)).toContain("SMTP timeout");
  });

  it("explains a denial with its note", async () => {
    const denied = decision({
      decision_note: "Wrong customer",
      status: "denied",
    });
    const api = fakeApi([denied]);

    const failure = await api.client
      .guard(REQUEST, () => Promise.resolve())
      .catch((error: unknown) => error);

    expect(String(failure)).toContain("denied (Wrong customer)");
  });
});
