import { describe, expect, it } from "vitest";
import {
  ApprovalApiError,
  NotApprovedError,
  RunStoppedError,
} from "./errors.js";
import { APPROVED, decision, fakeApi, refusal } from "./test-support.js";

const SEND = { action: "email.send", summary: "Send the invoice" };
const STOPPED = refusal("run_stopped");

describe("asking in a run", () => {
  it("sends the request's run", async () => {
    const api = fakeApi([decision()]);

    await api.client.ask({ ...SEND, run: "job-42" });

    expect(api.calls[0]?.body).toMatchObject({ run: "job-42" });
  });

  it("sends the client's run when the request names none", async () => {
    const api = fakeApi([decision()], [], { run: "nightly:7" });

    await api.client.ask(SEND);

    expect(api.calls[0]?.body).toMatchObject({ run: "nightly:7" });
  });

  it("sends the request's run over the client's", async () => {
    const api = fakeApi([decision()], [], { run: "nightly:7" });

    await api.client.ask({ ...SEND, run: "job-42" });

    expect(api.calls[0]?.body).toMatchObject({ run: "job-42" });
  });

  it("leaves the run out when there is none", async () => {
    const api = fakeApi([decision()]);

    await api.client.ask(SEND);

    expect(api.calls[0]?.body).not.toHaveProperty("run");
  });

  it("makes each character the API refuses an underscore", async () => {
    const api = fakeApi([decision()]);

    await api.client.ask({ ...SEND, run: " job 42/ü " });

    expect(api.calls[0]?.body).toMatchObject({ run: "job_42__" });
  });

  it("cuts a run to the 200 characters the API accepts", async () => {
    const api = fakeApi([decision()]);

    await api.client.ask({ ...SEND, run: "r".repeat(250) });

    expect(api.calls[0]?.body?.run).toHaveLength(200);
  });

  it("leaves out a run with nothing in it", async () => {
    const api = fakeApi([decision()], [], { run: "   " });

    await api.client.ask(SEND);

    expect(api.calls[0]?.body).not.toHaveProperty("run");
  });
});

describe("a run a person stopped", () => {
  it("refuses asking with a RunStoppedError", async () => {
    const api = fakeApi([STOPPED], [409]);

    const failure = await api.client.ask(SEND).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RunStoppedError);
    expect(failure).toBeInstanceOf(ApprovalApiError);
    expect(failure).toMatchObject({ code: "run_stopped", status: 409 });
  });

  it("never runs a guarded action", async () => {
    const api = fakeApi([STOPPED], [409]);
    let ran = false;

    const failure = api.client.guard(SEND, () => {
      ran = true;
      return Promise.resolve();
    });

    await expect(failure).rejects.toBeInstanceOf(RunStoppedError);
    expect(ran).toBe(false);
  });

  it("is named in a refusal of an approval it stopped", async () => {
    const stopped = { ...APPROVED, allowed: false, pause: "run" as const };
    const api = fakeApi([stopped]);

    const failure = api.client.guard(SEND, () => Promise.resolve());

    await expect(failure).rejects.toBeInstanceOf(NotApprovedError);
    await expect(failure).rejects.toThrow(
      "Not approved: the request is approved, but a person stopped this run."
    );
  });

  it("names a containment as voiding an earlier approval for good", async () => {
    const contained = {
      ...APPROVED,
      allowed: false,
      pause: "contained" as const,
    };
    const api = fakeApi([contained]);

    const failure = api.client.guard(SEND, () => Promise.resolve());

    await expect(failure).rejects.toThrow(
      "this agent was contained after it asked, so this approval is void for good"
    );
  });
});
