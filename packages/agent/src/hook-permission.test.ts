import { describe, expect, it } from "vitest";
import {
  APPROVED,
  APPROVED_WITH_CHANGES,
  decision,
  OUT_OF_SCOPE,
  refusal,
  runHook,
} from "./test-support.js";

/** What Claude Code sends when it is about to show its own prompt. */
const ASKING = {
  cwd: "/repo",
  hook_event_name: "PermissionRequest",
  tool_input: { command: "git push origin main" },
  tool_name: "Bash",
};

describe("the Claude Code hook on a permission request", () => {
  it("grants the permission a person approved", async () => {
    const { output } = await runHook(ASKING, [APPROVED]);

    expect(output).toEqual({
      decision: { behavior: "allow" },
      hookEventName: "PermissionRequest",
    });
  });

  it("refuses the permission a person denied, telling Claude why", async () => {
    const denied = decision({ decision_note: "Not on main", status: "denied" });

    const { output } = await runHook(ASKING, [denied]);

    expect(output.decision.behavior).toBe("deny");
    expect(output.decision.message).toContain("denied (Not on main)");
  });

  it("refuses the permission when the approval came with changes", async () => {
    const { output } = await runHook(ASKING, [APPROVED_WITH_CHANGES]);

    expect(output.decision.behavior).toBe("deny");
    expect(output.decision.message).toContain("Approved only with changes");
  });

  it("refuses a call the agent key may not ask about", async () => {
    const { output } = await runHook(ASKING, [OUT_OF_SCOPE], [403]);

    expect(output.decision.behavior).toBe("deny");
    expect(output.decision.message).toContain("Not allowed");
  });

  it("prints nothing when the service cannot be reached, so Claude Code asks itself", async () => {
    const { code, printed } = await runHook(
      ASKING,
      [refusal("internal")],
      [500]
    );

    expect(code).toBe(0);
    expect(printed).toEqual([]);
  });

  it("leaves Claude Code's own questions to the person at the terminal", async () => {
    const question = { ...ASKING, tool_name: "AskUserQuestion" };

    const { api, printed } = await runHook(question, [APPROVED]);

    expect(api.calls).toEqual([]);
    expect(printed).toEqual([]);
  });

  it("hands back to Claude Code's prompt when nobody answers in time", async () => {
    const expired = decision({ status: "expired" });

    const { printed } = await runHook(ASKING, [expired]);

    expect(printed).toEqual([]);
  });

  it("asks with the same action name as before a tool runs", async () => {
    const { api } = await runHook(ASKING, [APPROVED]);

    expect(api.calls[0]?.body).toMatchObject({
      action: "shell.run",
      summary: "Run the command: git push origin main",
    });
  });

  it("answers a permission request from Codex the PreToolUse way", async () => {
    const { output } = await runHook(ASKING, [APPROVED], [], "codex");

    expect(output.permissionDecision).toBeUndefined();
    expect(output.additionalContext).toContain("Approved by");
  });
});
