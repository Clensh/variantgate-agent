import { describe, expect, it } from "vitest";
import { APPROVED, runHook } from "./test-support.js";

/** A Write as Claude Code sends it to a PreToolUse hook. */
function write(filePath: string, event = "PreToolUse") {
  return {
    cwd: "/repo",
    hook_event_name: event,
    tool_input: { content: "{}", file_path: filePath },
    tool_name: "Write",
  };
}

describe("the Claude Code hook before a file edit", () => {
  it("asks a person before the agent rewrites Claude Code's own settings", async () => {
    const call = write("/home/ada/.claude/settings.json");

    const { api, output } = await runHook(call, [APPROVED]);

    expect(api.calls).toHaveLength(1);
    expect(output.permissionDecision).toBe("allow");
  });

  it("asks before a project's .claude/settings.local.json changes", async () => {
    const { api } = await runHook(write(".claude/settings.local.json"), [
      APPROVED,
    ]);

    expect(api.calls).toHaveLength(1);
  });

  it("leaves every other edit to Claude Code's own rules, asking nobody", async () => {
    const { api, printed } = await runHook(write("src/app.ts"), [APPROVED]);

    expect(api.calls).toEqual([]);
    expect(printed).toEqual([]);
  });

  it("still sends a Write that reaches it as a permission request to the inbox", async () => {
    const call = write("src/app.ts", "PermissionRequest");

    const { api } = await runHook(call, [APPROVED]);

    expect(api.calls).toHaveLength(1);
  });
});
