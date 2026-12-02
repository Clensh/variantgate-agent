import { describe, expect, it } from "vitest";
import { ARGS, gateWith, PENDING, textOf } from "./test-mcp-gate.js";
import { APPROVED, APPROVED_WITH_CHANGES, decision } from "./test-support.js";

describe("the MCP proxy's gate", () => {
  it("lets a look-only tool through without asking", async () => {
    const { api, gate } = gateWith([APPROVED]);

    const ruling = await gate.rule("get_me", {});

    expect(ruling).toEqual({ pass: true });
    expect(api.calls).toHaveLength(0);
  });

  it("asks about any other tool as mcp.<server>.<tool>, with its arguments", async () => {
    const { api, gate } = gateWith([APPROVED]);

    await gate.rule("delete_repository", ARGS);

    expect(api.calls[0]?.body).toMatchObject({
      action: "mcp.github.delete_repository",
      details: ARGS,
      summary: "Use delete_repository from the github MCP server",
      ttl_seconds: 900,
    });
  });

  it("lets an approved call through once, naming the request", async () => {
    const { gate } = gateWith([APPROVED]);

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(ruling).toEqual({ pass: true, requestId: "r1" });
  });

  it("refuses a denied call with the person's reason", async () => {
    const { gate } = gateWith([
      decision({ decision_note: "Not today", status: "denied" }),
    ]);

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(textOf(ruling)).toContain(
      "Not approved: denied (Not today). Nothing was done."
    );
  });

  it("refuses a call approved only with changes, saying what was approved", async () => {
    const { gate } = gateWith([APPROVED_WITH_CHANGES]);

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(textOf(ruling)).toContain(
      'Approved only with changes by ada@example.com: "Send the invoice to Ada only"'
    );
  });

  it("refuses an approved call while the workspace is paused", async () => {
    const { gate } = gateWith([
      decision({ ...APPROVED, allowed: false, paused: true }),
    ]);

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(textOf(ruling)).toContain("approved, but every agent is paused");
  });

  it("waits in checks of at most 30 seconds, then tells the model to call again", async () => {
    const { api, gate } = gateWith([PENDING]);

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(api.calls.map((call) => call.url.split("?")[1])).toEqual([
      undefined,
      "wait_seconds=30",
      "wait_seconds=15",
    ]);
    expect(textOf(ruling)).toContain(
      "Call this tool again with exactly the same arguments"
    );
  });

  it("waits on the open request when the same call comes again, instead of asking twice", async () => {
    const { api, gate } = gateWith([PENDING, PENDING, PENDING, APPROVED]);
    await gate.rule("delete_repository", { owner: "acme", repo: "shop" });

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(ruling.pass).toBe(true);
    expect(api.calls.filter((call) => call.method === "POST")).toHaveLength(1);
  });

  it("asks again for the same tool with other arguments", async () => {
    const { api, gate } = gateWith([PENDING]);
    await gate.rule("delete_repository", ARGS);

    await gate.rule("delete_repository", { owner: "acme", repo: "blog" });

    expect(api.calls.filter((call) => call.method === "POST")).toHaveLength(2);
  });

  it("asks anew for the same call once an approval has been used", async () => {
    const { api, gate } = gateWith([APPROVED]);
    await gate.rule("delete_repository", ARGS);

    await gate.rule("delete_repository", ARGS);

    expect(api.calls.filter((call) => call.method === "POST")).toHaveLength(2);
  });
});
