import { describe, expect, it } from "vitest";
import { RUN_STOPPED } from "./run.js";
import { ARGS, gateWith, textOf } from "./test-mcp-gate.js";
import { APPROVED, refusal } from "./test-support.js";

describe("the MCP proxy's gate and its run", () => {
  it("asks in the proxy's run", async () => {
    const { api, gate } = gateWith([APPROVED], [], { run: "mcp-proxy:1" });

    await gate.rule("delete_repository", ARGS);

    expect(api.calls[0]?.body).toMatchObject({ run: "mcp-proxy:1" });
  });

  it("refuses a call in a run a person stopped, and says not to retry", async () => {
    const { gate } = gateWith([refusal("run_stopped")], [409]);

    const ruling = await gate.rule("delete_repository", ARGS);

    expect(textOf(ruling)).toBe(`Not run: ${RUN_STOPPED}`);
  });

  it("asks no more once its run was stopped", async () => {
    const { api, gate } = gateWith([refusal("run_stopped")], [409]);
    await gate.rule("delete_repository", ARGS);

    const again = await gate.rule("push_files", ARGS);

    expect(textOf(again)).toBe(`Not run: ${RUN_STOPPED}`);
    expect(api.calls).toHaveLength(1);
  });

  it("still lets look-only tools through once its run was stopped", async () => {
    const { gate } = gateWith([refusal("run_stopped")], [409]);
    await gate.rule("delete_repository", ARGS);

    const ruling = await gate.rule("get_me", {});

    expect(ruling.pass).toBe(true);
  });
});
