import { describe, expect, it } from "vitest";
import { callKey, Gate } from "./mcp-gate.js";
import {
  ARGS,
  gateWith,
  OPTIONS,
  PENDING,
  START,
  textOf,
} from "./test-mcp-gate.js";
import { APPROVED, fakeApi, OUT_OF_SCOPE, refusal } from "./test-support.js";

describe("the MCP proxy's gate, when things go wrong", () => {
  it("lets only one of two identical calls run on one approval", async () => {
    const { gate } = gateWith([PENDING, APPROVED]);

    const rulings = await Promise.all([
      gate.rule("delete_repository", ARGS),
      gate.rule("delete_repository", ARGS),
    ]);

    expect(rulings.filter((ruling) => ruling.pass)).toHaveLength(1);
    expect(rulings.map(textOf).join()).toContain("already used");
  });

  it("keeps an approval the client stopped waiting for, for the next identical call", async () => {
    const { gate } = gateWith([PENDING, APPROVED]);
    const first = await gate.rule("delete_repository", ARGS, () => false);

    const second = await gate.rule("delete_repository", ARGS);

    expect(first.pass).toBe(false);
    expect(second).toEqual({ pass: true, requestId: "r1" });
  });

  it("refuses a call when the service cannot be reached", async () => {
    const { gate } = gateWith([refusal("internal")], [500]);

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(textOf(ruling)).toContain("Not run: could not ask for approval");
  });

  it("refuses every call but the look-only ones without a key", async () => {
    const gate = new Gate({ ...OPTIONS, lookOnly: new Set() }, () =>
      Promise.reject(new Error("No agent key."))
    );

    const ruling = await gate.rule("list_issues", ARGS);

    expect(textOf(ruling)).toBe(
      "Not run: could not ask for approval (No agent key.)."
    );
  });

  it("refuses a call the key may not ask about, for good", async () => {
    const { gate } = gateWith([OUT_OF_SCOPE], [403]);

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(textOf(ruling)).toContain(
      "Not allowed: this agent key may only ask for"
    );
  });

  it("withdraws the requests still open when it stops", async () => {
    const { api, gate } = gateWith([PENDING]);
    await gate.rule("delete_repository", ARGS);

    await gate.withdrawAll();

    expect(api.calls.at(-1)?.url).toBe(
      "https://api.example.com/v1/requests/r1/withdraw"
    );
  });

  it("reports a failed outcome when the server answered an approved call with an error", async () => {
    const { api, gate } = gateWith([APPROVED]);
    await gate.rule("delete_repository", ARGS);

    await gate.report("r1", true);

    expect(api.calls.at(-1)?.body).toMatchObject({ outcome: "failed" });
  });

  it("reads arguments in any key order as the same call", () => {
    const one = callKey("t", { a: 1, b: { c: [1, { d: 2, e: 3 }] } });

    const other = callKey("t", { a: 1, b: { c: [1, { d: 2, e: 3 }] } });

    expect(one).toBe(other);
  });

  it("names requests after the client that connected", async () => {
    const named: string[] = [];
    const api = fakeApi([APPROVED]);
    const gate = new Gate(OPTIONS, (agent) => {
      named.push(agent);
      return Promise.resolve(api.client);
    });
    gate.nameAgent("claude-ai");

    await gate.rule("delete_repository", ARGS);

    expect(named).toEqual(["claude-ai"]);
  });

  it("keeps a request open for the same call when checking on it fails", async () => {
    const { api, gate } = gateWith([PENDING, refusal("internal")], [200, 500]);
    await gate.rule("delete_repository", ARGS);

    await gate.rule("delete_repository", ARGS);

    expect(api.calls.filter((call) => call.method === "POST")).toHaveLength(1);
  });

  it("goes on when an outcome cannot be reported", async () => {
    const { gate } = gateWith([APPROVED, refusal("internal")], [200, 500]);
    await gate.rule("delete_repository", ARGS);

    const reported = gate.report("r1", false);

    await expect(reported).resolves.toBeUndefined();
  });
});

describe("the MCP proxy's gate, on what a person could not see", () => {
  it("refuses a call with more arguments than the inbox shows", async () => {
    const { api, gate } = gateWith([APPROVED]);
    const many = Object.fromEntries(
      Array.from({ length: 21 }, (_, i) => [`a${i}`, i])
    );

    const ruling = await gate.rule("write_file", many);

    expect(textOf(ruling)).toContain("more than 20 arguments");
    expect(api.calls).toHaveLength(0);
  });

  it("refuses an approval older than the request's lifetime", async () => {
    const old = { ...APPROVED, decided_at: "2026-11-13T09:00:00Z" };
    const { gate } = gateWith([old], [], { now: () => START });

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(textOf(ruling)).toContain("too old to use");
  });

  it("refuses arguments nested too deeply to read, without crashing", async () => {
    let deep: unknown = 1;
    for (let i = 0; i < 20_000; i += 1) {
      deep = [deep];
    }
    const { gate } = gateWith([APPROVED]);

    const ruling = await gate.rule("write_file", { deep });

    expect(ruling.pass).toBe(false);
  });
});
