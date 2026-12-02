import { describe, expect, it } from "vitest";
import { ApprovalApiError, RunLinkedError } from "./errors.js";
import type { RunLink } from "./run-link.js";
import { fakeApi, refusal } from "./test-support.js";

const LINKED: RunLink = {
  depth: 1,
  family: 2,
  parent: "ticket-4411",
  root: "ticket-4411",
  run: "ticket-4411.research",
};

describe("sub-agent runs", () => {
  it("links the sub-agent's run below its parent", async () => {
    const api = fakeApi([LINKED], [201]);

    const linked = await api.client.linkRun(
      "ticket-4411.research",
      "ticket-4411"
    );

    expect(api.calls[0]?.method).toBe("PUT");
    expect(api.calls[0]?.url).toBe(
      "https://api.example.com/v1/runs/ticket-4411.research/parent"
    );
    expect(api.calls[0]?.body).toEqual({ parent: "ticket-4411" });
    expect(linked?.root).toBe("ticket-4411");
  });

  it("sends run ids as the API accepts them", async () => {
    const api = fakeApi([LINKED], [201]);

    await api.client.linkRun("job 7/research", "job 7");

    expect(api.calls[0]?.url).toContain("/v1/runs/job_7_research/parent");
    expect(api.calls[0]?.body).toEqual({ parent: "job_7" });
  });

  it("throws RunLinkedError when the run already has another parent", async () => {
    const api = fakeApi([refusal("run_linked")], [409]);

    await expect(api.client.linkRun("sub", "other")).rejects.toBeInstanceOf(
      RunLinkedError
    );
  });

  it("answers null on a server older than sub-agent runs", async () => {
    const api = fakeApi([refusal("not_found")], [404]);

    expect(await api.client.linkRun("sub", "top")).toBeNull();
  });

  it("throws a refused link, such as a loop", async () => {
    const api = fakeApi([refusal("invalid_request")], [422]);

    await expect(api.client.linkRun("top", "sub")).rejects.toBeInstanceOf(
      ApprovalApiError
    );
  });

  it("refuses an empty run id, calling nothing", async () => {
    const api = fakeApi([LINKED]);

    await expect(api.client.linkRun("  ", "top")).rejects.toBeInstanceOf(
      ApprovalApiError
    );
    expect(api.calls).toHaveLength(0);
  });
});
