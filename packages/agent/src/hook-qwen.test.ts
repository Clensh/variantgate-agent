import { describe, expect, it } from "vitest";
import { LOOK_ONLY_TOOLS, QWEN_MATCHER } from "./hook-qwen.js";
import { requestFor } from "./hook-request.js";
import {
  APPROVED,
  APPROVED_WITH_CHANGES,
  decision,
  OUT_OF_SCOPE,
  refusal,
  runHook,
} from "./test-support.js";

const SHELL = {
  cwd: "/repo",
  hook_event_name: "PreToolUse",
  permission_mode: "yolo",
  session_id: "s1",
  tool_input: { command: "rm -rf build" },
  tool_name: "run_shell_command",
  tool_use_id: "toolu_1",
};

/** Runs the Qwen Code hook on `call` and returns what it answered. */
async function qwen(
  answers: Parameters<typeof runHook>[1],
  statuses: number[] = [],
  env: Record<string, string | undefined> = {},
  call: unknown = SHELL
) {
  return await runHook(call, answers, statuses, "qwen-code", env);
}

describe("the Qwen Code hook", () => {
  it("allows a call a person approved, naming who did", async () => {
    const { code, output } = await qwen([APPROVED]);

    expect(code).toBe(0);
    expect(output).toEqual({
      hookEventName: "PreToolUse",
      permissionDecision: "allow",
      permissionDecisionReason: "Approved by ada@example.com.",
    });
  });

  it("denies a call a person denied, with the reason for the model", async () => {
    const { output } = await qwen([
      decision({ decision_note: "Not on main", status: "denied" }),
    ]);

    expect(output.permissionDecision).toBe("deny");
    expect(output.permissionDecisionReason).toContain("denied (Not on main)");
  });

  it("denies a call approved only with changes", async () => {
    const { output } = await qwen([APPROVED_WITH_CHANGES]);

    expect(output.permissionDecision).toBe("deny");
  });

  it("denies, never asks, when the service cannot be reached", async () => {
    const { output } = await qwen([refusal("internal")], [500]);

    expect(output.permissionDecision).toBe("deny");
    expect(output.permissionDecisionReason).toContain("Could not reach");
  });

  it("denies a call the agent key may not ask about", async () => {
    const { output } = await qwen([OUT_OF_SCOPE], [403]);

    expect(output.permissionDecision).toBe("deny");
  });

  it("denies a call nobody answered in time", async () => {
    const { output } = await qwen([decision({ status: "expired" })]);

    expect(output.permissionDecision).toBe("deny");
  });

  it("waits 30 seconds by default, ignoring a wait set for other clients", async () => {
    const { api } = await qwen([decision(), APPROVED], [], {
      VARIANTGATE_HOOK_WAIT: "120",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 60 });
  });

  it("waits as long as VARIANTGATE_QWEN_HOOK_WAIT says", async () => {
    const { api } = await qwen([decision(), APPROVED], [], {
      VARIANTGATE_QWEN_HOOK_WAIT: "20",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 50 });
  });

  it("never waits past 35 seconds, leaving room before Qwen Code's 60", async () => {
    const { api } = await qwen([decision(), APPROVED], [], {
      VARIANTGATE_QWEN_HOOK_WAIT: "120",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 65 });
  });

  it("denies a call that does not say which tool it is, asking nobody", async () => {
    const { api, output } = await qwen([APPROVED], [], {}, { tool_input: {} });

    expect(output.permissionDecision).toBe("deny");
    expect(api.calls).toHaveLength(0);
  });

  it("denies a call it cannot read at all", async () => {
    const { output } = await qwen([APPROVED], [], {}, "not json");

    expect(output.permissionDecision).toBe("deny");
  });
});

const BUILT_IN: [string, Record<string, string>, string, string][] = [
  ["run_shell_command", { command: "ls" }, "shell.run", "Run the command: ls"],
  ["write_file", { file_path: "a.ts" }, "file.write", "Write the file a.ts"],
  ["edit", { file_path: "a.ts" }, "file.edit", "Edit the file a.ts"],
  [
    "notebook_edit",
    { notebook_path: "n.ipynb" },
    "file.edit",
    "Edit the notebook n.ipynb",
  ],
  [
    "web_fetch",
    { url: "https://x.example" },
    "web.fetch",
    "Fetch https://x.example",
  ],
  ["web_search", { query: "q" }, "web.search", "Search the web for: q"],
  ["save_memory", {}, "tool.save_memory", "Use the save_memory tool"],
  ["cron_create", {}, "tool.cron_create", "Use the cron_create tool"],
];

describe("requestFor a Qwen Code tool", () => {
  it.each(BUILT_IN)("names %s", (tool, input, action, summary) => {
    const call = { tool_input: input, tool_name: tool };

    expect(requestFor(call, "qwen-code")).toMatchObject({ action, summary });
  });

  it("names an MCP tool by its server and tool", () => {
    const call = { tool_name: "mcp__shop__refund_order" };

    expect(requestFor(call, "qwen-code")).toMatchObject({
      action: "mcp.shop.refund_order",
      summary: "Use refund_order from the shop MCP server",
    });
  });

  it("keeps the hash Qwen Code adds to a name it had to change", () => {
    const call = { tool_name: "mcp__my_shop__refund_order_1jzbn48" };

    expect(requestFor(call, "qwen-code").action).toBe(
      "mcp.my_shop.refund_order_1jzbn48"
    );
  });

  it("keeps a tool name that holds __ whole", () => {
    const call = { tool_name: "mcp__db__drop__all" };

    expect(requestFor(call, "qwen-code").action).toBe("mcp.db.drop__all");
  });

  it("shows the folder the call runs in", () => {
    expect(requestFor(SHELL, "qwen-code").details).toMatchObject({
      command: "rm -rf build",
      cwd: "/repo",
    });
  });
});

describe("the matcher setup writes for Qwen Code", () => {
  const matches = (tool: string) => new RegExp(QWEN_MATCHER, "u").test(tool);

  it.each(LOOK_ONLY_TOOLS)("leaves out %s, which only looks", (tool) => {
    expect(matches(tool)).toBe(false);
  });

  it.each([
    "run_shell_command",
    "write_file",
    "edit",
    "exec",
    "mcp__shop__refund_order",
    "read_file_and_delete",
    "a_tool_added_later",
  ])("picks %s", (tool) => {
    expect(matches(tool)).toBe(true);
  });
});
