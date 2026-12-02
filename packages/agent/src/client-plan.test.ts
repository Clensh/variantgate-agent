import { describe, expect, it } from "vitest";
import { ApprovalApiError, PlanLockedError } from "./errors.js";
import { fakeApi, refusal } from "./test-support.js";
import type { RunPlan } from "./types.js";

const PLAN = {
  goal: "Answer ticket 4411",
  steps: [{ action: "crm.read" }, { action: "email.send", max: 1 }],
};

const DECLARED: RunPlan = {
  after_untrusted: false,
  declared_at: "2026-11-29T10:00:00Z",
  goal: "Answer ticket 4411",
  held: 0,
  requests_before: 0,
  run: "ticket-4411",
  steps: [
    { action: "crm.read", used: 2 },
    { action: "email.send", max: 1, used: 1 },
  ],
};

describe("run plans", () => {
  it("declares the plan for the client's run", async () => {
    const api = fakeApi([DECLARED], [201], { run: "ticket-4411" });

    await api.client.declarePlan(PLAN);

    expect(api.calls[0]?.method).toBe("PUT");
    expect(api.calls[0]?.url).toBe(
      "https://api.example.com/v1/runs/ticket-4411/plan"
    );
    expect(api.calls[0]?.body).toEqual(PLAN);
  });

  it("declares the plan for the run it is given over the client's", async () => {
    const api = fakeApi([DECLARED], [201], { run: "nightly" });

    await api.client.declarePlan(PLAN, "job 7");

    expect(api.calls[0]?.url).toContain("/v1/runs/job_7/plan");
  });

  it("throws PlanLockedError when the run already has another plan", async () => {
    const api = fakeApi([refusal("plan_locked")], [409], { run: "t1" });

    await expect(api.client.declarePlan(PLAN)).rejects.toBeInstanceOf(
      PlanLockedError
    );
  });

  it("refuses to declare a plan without a run, calling nothing", async () => {
    const api = fakeApi([DECLARED]);

    await expect(api.client.declarePlan(PLAN)).rejects.toBeInstanceOf(
      ApprovalApiError
    );
    expect(api.calls).toHaveLength(0);
  });

  it("reads how much of each step the run has used", async () => {
    const api = fakeApi([DECLARED], [200], { run: "ticket-4411" });

    const plan = await api.client.getPlan();

    expect(api.calls[0]?.method).toBe("GET");
    expect(plan?.steps.map((step) => step.used)).toEqual([2, 1]);
  });

  it("declares nothing, answering null, on a server older than run plans", async () => {
    const api = fakeApi([refusal("not_found")], [404], { run: "t1" });

    expect(await api.client.declarePlan(PLAN)).toBeNull();
  });

  it("reads no plan as null", async () => {
    const api = fakeApi([refusal("not_found")], [404], { run: "t1" });

    expect(await api.client.getPlan()).toBeNull();
  });

  it("throws other refusals when reading a plan", async () => {
    const api = fakeApi([refusal("unauthorized")], [401], { run: "t1" });

    await expect(api.client.getPlan()).rejects.toBeInstanceOf(ApprovalApiError);
  });
});
