import { describe, expect, it } from "vitest";
import { DROID_MATCHER } from "./hook-droid.js";
import { requestFor } from "./hook-request.js";
import {
  APPROVED,
  APPROVED_WITH_CHANGES,
  decision,
  OUT_OF_SCOPE,
  refusal,
  runHook,
} from "./test-support.js";

/** A shell command, as Droid 1.17.2 sends it to a PreToolUse hook. */
const SHELL = {
  cwd: "/repo",
  hook_event_name: "PreToolUse",
  permission_mode: "auto-low",
  session_id: "s1",
  tool_input: { command: "rm -rf build", riskLevel: "high" },
  tool_name: "Execute",
};

/** Runs the Droid hook on `call` and returns what it printed. */
function droid(
  answers: Parameters<typeof runHook>[1],
  statuses: number[] = [],
  env: Record<string, string | undefined> = {},
  call: unknown = SHELL
) {
  return runHook(call, answers, statuses, "droid", env);
}

const asked = (name: string, input: Record<string, unknown> = {}) =>
  requestFor({ tool_input: input, tool_name: name }, "droid");

describe("the Factory Droid hook", () => {
  it("prints nothing on a yes, so Droid's own permissions still apply", async () => {
    const { code, printed } = await droid([APPROVED]);

    expect(code).toBe(0);
    expect(printed).toEqual([]);
  });

  it("denies a call a person denied, with the reason for the model", async () => {
    const { output } = await droid([
      decision({ decision_note: "Not on main", status: "denied" }),
    ]);

    expect(output.permissionDecision).toBe("deny");
    expect(output.permissionDecisionReason).toContain("denied (Not on main)");
  });

  it("denies a call approved only with changes", async () => {
    const { output } = await droid([APPROVED_WITH_CHANGES]);

    expect(output.permissionDecision).toBe("deny");
  });

  it("denies, never asks, when the service cannot be reached", async () => {
    const { output } = await droid([refusal("internal")], [500]);

    expect(output.permissionDecision).toBe("deny");
  });

  it("denies a call the agent key may not ask about", async () => {
    const { output } = await droid([OUT_OF_SCOPE], [403]);

    expect(output.permissionDecision).toBe("deny");
  });

  it("exits 2 without a key, which Droid reads as a no", async () => {
    const { code } = await droid([APPROVED], [], {
      VARIANTGATE_KEY: undefined,
    });

    expect(code).toBe(2);
  });

  it("denies a call that names no tool without asking", async () => {
    const { output, api } = await droid([APPROVED], [], {}, { cwd: "/repo" });

    expect(output.permissionDecision).toBe("deny");
    expect(api.calls).toEqual([]);
  });

  it("waits 100 seconds by default, ignoring a wait set for other clients", async () => {
    const { api } = await droid([decision(), APPROVED], [], {
      VARIANTGATE_HOOK_WAIT: "600",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 130 });
  });

  it("never waits past 110 seconds, whatever the setting", async () => {
    const { api } = await droid([decision(), APPROVED], [], {
      VARIANTGATE_DROID_HOOK_WAIT: "900",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 140 });
  });
});

describe("what the Factory Droid hook asks", () => {
  it("asks about a command as shell.run, with the folder", async () => {
    const { api } = await droid([APPROVED]);

    expect(api.calls[0]?.body).toMatchObject({
      action: "shell.run",
      details: { command: "rm -rf build", cwd: "/repo" },
      summary: "Run the command: rm -rf build",
    });
  });

  it.each([
    ["Create", "file.write"],
    ["Edit", "file.edit"],
    ["FetchUrl", "web.fetch"],
    ["WebSearch", "web.search"],
  ])("asks about %s as %s", (tool, action) => {
    expect(asked(tool).action).toBe(action);
  });

  it("names an MCP tool by its server, split at Droid's three underscores", () => {
    expect(asked("my-shop___refund_order").action).toBe(
      "mcp.my-shop.refund_order"
    );
  });

  it.each(["shop____refund", "a___b___c", "___refund", "shop___"])(
    "asks about %s under the whole name, since the server is unclear",
    (tool) => {
      expect(asked(tool).action).toBe(`mcp.${tool}`);
    }
  );

  it("asks about any other tool, such as a subagent, under its own name", () => {
    expect(asked("Task").action).toBe("tool.Task");
  });
});

describe("the Factory Droid matcher", () => {
  const picked = (tool: string) => new RegExp(DROID_MATCHER, "u").test(tool);

  it.each(["Read", "LS", "Grep", "Glob", "ToolSearch", "TodoWrite"])(
    "leaves out %s, which only looks or plans",
    (tool) => {
      expect(picked(tool)).toBe(false);
    }
  );

  it.each([
    "Execute",
    "Create",
    "Edit",
    "Task",
    "my-shop___refund_order",
    "ReadX",
  ])("picks %s", (tool) => {
    expect(picked(tool)).toBe(true);
  });
});
