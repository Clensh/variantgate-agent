import { describe, expect, it } from "vitest";
import { requestFor } from "./hook-request.js";
import {
  APPROVED,
  APPROVED_WITH_CHANGES,
  decision,
  refusal,
  runHook,
} from "./test-support.js";

/** A shell command, as the extension `setup pi` writes sends it. */
const SHELL = {
  cwd: "/repo",
  hook_event_name: "PreToolUse",
  session_id: "019b-pi",
  tool_input: { command: "rm -rf build" },
  tool_name: "bash",
};

/** Runs the Pi hook on `call` and returns what it printed. */
async function pi(
  answers: Parameters<typeof runHook>[1],
  statuses: number[] = [],
  env: Record<string, string | undefined> = {},
  call: unknown = SHELL
) {
  const run = await runHook(call, answers, statuses, "pi", env);
  return { ...run, answer: JSON.parse(run.printed[0] ?? "null") };
}

const asked = (name: string, input: Record<string, unknown> = {}) =>
  requestFor({ tool_input: input, tool_name: name }, "pi");

describe("the Pi hook", () => {
  it("allows a call a person approved", async () => {
    const { answer } = await pi([APPROVED]);

    expect(answer).toEqual({ decision: "allow" });
  });

  it("denies a call a person denied, with the reason for the model", async () => {
    const { answer } = await pi([
      decision({ decision_note: "Not on main", status: "denied" }),
    ]);

    expect(answer.decision).toBe("deny");
    expect(answer.reason).toContain("denied (Not on main)");
  });

  it("denies a call approved only with changes", async () => {
    const { answer } = await pi([APPROVED_WITH_CHANGES]);

    expect(answer.decision).toBe("deny");
  });

  it("denies when the service cannot be reached", async () => {
    const { answer } = await pi([refusal("internal")], [500]);

    expect(answer.decision).toBe("deny");
  });

  it("asks about the command in the folder Pi runs it in", async () => {
    const { api } = await pi([APPROVED]);

    expect(api.calls[0]?.body).toMatchObject({
      action: "shell.run",
      details: { command: "rm -rf build", cwd: "/repo" },
      summary: "Run the command: rm -rf build",
    });
  });

  it("files the call under Pi's session as its run", async () => {
    const { api } = await pi([APPROVED]);

    expect(api.calls[0]?.body).toMatchObject({ run: "pi:019b-pi" });
  });

  it("denies a call that names no tool without asking", async () => {
    const { answer, api } = await pi([APPROVED], [], {}, { cwd: "/r" });

    expect(answer.decision).toBe("deny");
    expect(api.calls).toEqual([]);
  });

  it.each(["read", "grep", "find", "ls", "tool_search"])(
    "lets %s go ahead without asking",
    async (tool) => {
      const call = { ...SHELL, tool_input: { path: "." }, tool_name: tool };

      const { answer, api } = await pi([], [], {}, call);

      expect(answer).toEqual({ decision: "allow" });
      expect(api.calls).toEqual([]);
    }
  );
});

describe("Pi's tools as requests", () => {
  it("asks about a PowerShell command as a shell command", () => {
    expect(asked("powershell", { command: "Remove-Item build" })).toMatchObject(
      {
        action: "shell.run",
        summary: "Run the command: Remove-Item build",
      }
    );
  });

  it("names the file a write creates", () => {
    expect(asked("write", { content: "x", path: "src/a.ts" })).toMatchObject({
      action: "file.write",
      summary: "Write the file src/a.ts",
    });
  });

  it("names the file an edit changes", () => {
    const edits = [{ newText: "b", oldText: "a" }];

    expect(asked("edit", { edits, path: "README.md" })).toMatchObject({
      action: "file.edit",
      summary: "Edit the file README.md",
    });
  });

  it("asks about a codemode script, which calls other tools", () => {
    expect(asked("codemode", { code: "await tools.bash({})" }).action).toBe(
      "tool.codemode"
    );
  });

  it("names an MCP tool's server and tool", () => {
    expect(asked("mcp__github__create_issue")).toMatchObject({
      action: "mcp.github.create_issue",
      summary: "Use create_issue from the github MCP server",
    });
  });

  it("gives an extension's own tool an action of its own", () => {
    expect(asked("deploy_site").action).toBe("tool.deploy_site");
  });
});
