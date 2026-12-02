import { describe, expect, it } from "vitest";
import { APPROVED, decision, fakeApi, refusal } from "./test-support.js";

describe("waitForDecision", () => {
  it("returns a decided request without calling the API", async () => {
    const api = fakeApi([]);

    const result = await api.client.waitForDecision(APPROVED);

    expect(result).toBe(APPROVED);
    expect(api.calls).toEqual([]);
  });

  it("keeps waiting while the request is pending", async () => {
    const api = fakeApi([decision(), APPROVED]);

    const result = await api.client.waitForDecision(decision());

    expect(result.status).toBe("approved");
    expect(api.calls).toHaveLength(2);
  });

  it("waits at most thirty seconds per call", async () => {
    const api = fakeApi([APPROVED]);

    await api.client.waitForDecision(decision());

    expect(api.calls[0]?.url).toContain("wait_seconds=30");
  });

  it("waits no longer than asked to", async () => {
    const api = fakeApi([APPROVED]);

    await api.client.waitForDecision(decision(), { timeoutMs: 5000 });

    expect(api.calls[0]?.url).toContain("wait_seconds=5");
  });

  it("withdraws a request still pending when the time is up", async () => {
    const api = fakeApi([decision({ status: "withdrawn" })]);
    api.advance(16 * 60 * 1000);

    const result = await api.client.waitForDecision(decision());

    expect(result.status).toBe("withdrawn");
    expect(api.calls[0]?.url).toContain("/withdraw");
  });

  it("reads the decision when one arrived just before withdrawing", async () => {
    const api = fakeApi([refusal("already_decided"), APPROVED], [409, 200]);
    api.advance(16 * 60 * 1000);

    const result = await api.client.waitForDecision(decision());

    expect(result.status).toBe("approved");
  });

  it("passes on any other failure while withdrawing", async () => {
    const api = fakeApi([refusal("unauthorized")], [401]);
    api.advance(16 * 60 * 1000);

    const failure = api.client.waitForDecision(decision()).catch((e) => e);

    expect(await failure).toMatchObject({ code: "unauthorized" });
  });
});
