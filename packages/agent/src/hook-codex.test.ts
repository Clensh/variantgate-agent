import { describe, expect, it } from "vitest";
import { APPROVED, decision, runHook } from "./test-support.js";

/** What Codex sends its PreToolUse hook before a shell command. */
const BASH = {
  cwd: "/repo",
  hook_event_name: "PreToolUse",
  session_id: "s1",
  tool_input: { command: "git push origin main" },
  tool_name: "Bash",
};

describe("the Codex hook", () => {
  it("lets an approved command run without the allow Codex reads as a failed hook", async () => {
    const { output } = await runHook(BASH, [APPROVED], [], "codex");

    expect(output.permissionDecision).toBeUndefined();
    expect(output.additionalContext).toContain("Approved by");
  });

  it("blocks a command a person denied and tells Codex why", async () => {
    const denied = decision({ decision_note: "Not on main", status: "denied" });

    const { output } = await runHook(BASH, [denied], [], "codex");

    expect(output.permissionDecision).toBe("deny");
    expect(output.permissionDecisionReason).toContain("denied (Not on main)");
  });
});
