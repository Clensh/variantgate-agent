import { describe, expect, it } from "vitest";
import { ApprovalApiError, OnBehalfLockedError } from "./errors.js";
import type { RunOnBehalf } from "./on-behalf.js";
import { fakeApi, refusal } from "./test-support.js";

const LOCK = {
  label: "Ana Lopez, ticket 4411",
  parties: ["ana@example.com", "cus_8812"],
};

const DECLARED: RunOnBehalf = {
  after_untrusted: false,
  declared_at: "2026-12-02T10:00:00Z",
  held: 0,
  label: "Ana Lopez, ticket 4411",
  parties: ["ana@example.com", "cus_8812"],
  requests_before: 0,
  run: "ticket-4411",
};

describe("on-behalf-of locks", () => {
  it("declares whom the client's run works for", async () => {
    const api = fakeApi([DECLARED], [201], { run: "ticket-4411" });

    await api.client.declareOnBehalf(LOCK);

    expect(api.calls[0]?.method).toBe("PUT");
    expect(api.calls[0]?.url).toBe(
      "https://api.example.com/v1/runs/ticket-4411/on-behalf-of"
    );
    expect(api.calls[0]?.body).toEqual(LOCK);
  });

  it("declares the lock for the run it is given over the client's", async () => {
    const api = fakeApi([DECLARED], [201], { run: "nightly" });

    await api.client.declareOnBehalf(LOCK, "job 7");

    expect(api.calls[0]?.url).toContain("/v1/runs/job_7/on-behalf-of");
  });

  it("throws OnBehalfLockedError when the run already works for someone else", async () => {
    const api = fakeApi([refusal("on_behalf_locked")], [409], { run: "t1" });

    await expect(api.client.declareOnBehalf(LOCK)).rejects.toBeInstanceOf(
      OnBehalfLockedError
    );
  });

  it("refuses to declare a lock without a run, calling nothing", async () => {
    const api = fakeApi([DECLARED]);

    await expect(api.client.declareOnBehalf(LOCK)).rejects.toBeInstanceOf(
      ApprovalApiError
    );
    expect(api.calls).toHaveLength(0);
  });

  it("answers null when the server is older than locks", async () => {
    const api = fakeApi([refusal("not_found")], [404], { run: "t1" });

    expect(await api.client.declareOnBehalf(LOCK)).toBeNull();
  });

  it("reads the run's lock back", async () => {
    const api = fakeApi([DECLARED], [200], { run: "ticket-4411" });

    const lock = await api.client.getOnBehalf();

    expect(api.calls[0]?.method).toBe("GET");
    expect(lock?.parties).toEqual(["ana@example.com", "cus_8812"]);
  });

  it("sends only the fields the API knows", async () => {
    const api = fakeApi([DECLARED], [201], { run: "t1" });
    const extra = { ...LOCK, note: "not sent" };

    await api.client.declareOnBehalf(extra);

    expect(api.calls[0]?.body).toEqual(LOCK);
  });
});
