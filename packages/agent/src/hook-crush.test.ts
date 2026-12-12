import { describe, expect, it } from "vitest";
import { requestFor } from "./hook-request.js";
import {
  APPROVED,
  APPROVED_WITH_CHANGES,
  decision,
  OUT_OF_SCOPE,
  refusal,
  runHook,
} from "./test-support.js";

/** A shell command, as Crush 1.0.0 sends it to a PreToolUse hook. */
const SHELL = {
  cwd: "/repo",
  event: "PreToolUse",
  hook_event_name: "PreToolUse",
  session_id: "4a978129",
  tool_input: { command: "rm -rf build", description: "clean" },
  tool_name: "bash",
  tool_use_id: "call_1",
};

/** Runs the Crush hook on `call` and returns what it printed. */
async function crush(
  answers: Parameters<typeof runHook>[1],
  statuses: number[] = [],
  env: Record<string, string | undefined> = {},
  call: unknown = SHELL
) {
  const run = await runHook(call, answers, statuses, "crush", env);
  return { ...run, answer: JSON.parse(run.printed[0] ?? "null") };
}

const asked = (name: string, input: Record<string, unknown> = {}) =>
  requestFor({ tool_input: input, tool_name: name }, "crush");

describe("the Crush hook", () => {
  it("prints nothing on a yes, so Crush's own permissions still apply", async () => {
    const { code, printed } = await crush([APPROVED]);

    expect(code).toBe(0);
    expect(printed).toEqual([]);
  });

  it("denies a call a person denied, with the reason for the model", async () => {
    const { answer } = await crush([
      decision({ decision_note: "Not on main", status: "denied" }),
    ]);

    expect(answer.decision).toBe("deny");
    expect(answer.reason).toContain("denied (Not on main)");
  });

  it("denies a call approved only with changes", async () => {
    const { answer } = await crush([APPROVED_WITH_CHANGES]);

    expect(answer.decision).toBe("deny");
  });

  it("denies when the service cannot be reached", async () => {
    const { answer } = await crush([refusal("internal")], [500]);

    expect(answer.decision).toBe("deny");
  });

  it("denies a call the agent key may not ask about", async () => {
    const { answer } = await crush([OUT_OF_SCOPE], [403]);

    expect(answer.decision).toBe("deny");
  });

  it("exits 2 without a key, which Crush reads as a block", async () => {
    const { code } = await crush([APPROVED], [], {
      VARIANTGATE_KEY: undefined,
    });

    expect(code).toBe(2);
  });

  it("denies a call that names no tool without asking", async () => {
    const { answer, api } = await crush([APPROVED], [], {}, { event: "x" });

    expect(answer.decision).toBe("deny");
    expect(api.calls).toEqual([]);
  });

  it("lets a tool that only looks through without asking", async () => {
    const call = { tool_input: { file_path: "a.go" }, tool_name: "view" };

    const { printed, api } = await crush([APPROVED], [], {}, call);

    expect(printed).toEqual([]);
    expect(api.calls).toEqual([]);
  });

  it("waits 100 seconds by default, ignoring a wait set for other clients", async () => {
    const { api } = await crush([decision(), APPROVED], [], {
      VARIANTGATE_HOOK_WAIT: "600",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 130 });
  });

  it("never waits past 110 seconds, whatever the setting", async () => {
    const { api } = await crush([decision(), APPROVED], [], {
      VARIANTGATE_CRUSH_HOOK_WAIT: "900",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 140 });
  });
});

describe("what the Crush hook asks", () => {
  it("asks about a command as shell.run, with the folder and session", async () => {
    const { api } = await crush([APPROVED]);

    expect(api.calls[0]?.body).toMatchObject({
      action: "shell.run",
      details: { command: "rm -rf build", cwd: "/repo" },
      run: "crush:4a978129",
      summary: "Run the command: rm -rf build",
    });
  });

  it.each([
    ["write", "file.write"],
    ["edit", "file.edit"],
    ["multiedit", "file.edit"],
    ["lsp_rename", "file.edit"],
    ["lsp_replace_symbol", "file.edit"],
    ["job_kill", "shell.run"],
    ["fetch", "web.fetch"],
    ["download", "web.fetch"],
    ["agentic_fetch", "web.fetch"],
    ["sourcegraph", "web.search"],
    ["agent", "tool.delegate"],
  ])("asks about %s as %s", (tool, action) => {
    expect(asked(tool).action).toBe(action);
  });

  it("says a subagent's own tool calls are not checked", () => {
    expect(asked("agent", { prompt: "fix it" }).summary).toBe(
      "Hand a task to a subagent (its own tool calls are not checked): fix it"
    );
  });

  it("names an MCP tool by its server", () => {
    expect(asked("mcp__shop__refund_order").summary).toBe(
      "Use refund_order from the shop MCP server"
    );
  });

  it("keeps the whole name of an MCP tool Crush had to shorten", () => {
    expect(asked("mcp__docker_io__list__1a2b3c").summary).toBe(
      "Use the MCP tool mcp__docker_io__list__1a2b3c"
    );
  });

  it("asks about a tool it does not know by its name", () => {
    expect(asked("new_tool").summary).toBe("Use the new_tool tool");
  });
});
