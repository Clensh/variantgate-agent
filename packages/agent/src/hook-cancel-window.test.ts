import { describe, expect, it } from "vitest";
import { APPROVED, HELD, runHook, WITHDRAWN } from "./test-support.js";

const BASH = {
  hook_event_name: "PreToolUse",
  tool_input: { command: "npm publish" },
  tool_name: "Bash",
};

describe("the hook and a cancel window", () => {
  it("allows a call once its cancel window is over", async () => {
    const { api, output } = await runHook(BASH, [HELD, APPROVED]);

    expect(output.permissionDecision).toBe("allow");
    expect(api.calls).toHaveLength(2);
  });

  it("denies a call still in its window when the hook may wait no longer", async () => {
    const { output } = await runHook(BASH, [HELD, HELD, WITHDRAWN]);

    expect(output.permissionDecision).toBe("deny");
    expect(output.permissionDecisionReason).toContain(
      "Not done: withdrawn: it would have gone ahead only at 10:10 UTC"
    );
  });

  it("withdraws the approval it could not wait out", async () => {
    const { api } = await runHook(BASH, [HELD, HELD, WITHDRAWN]);

    expect(api.calls.at(-1)?.url).toContain("/v1/requests/r1/withdraw");
  });

  it("says so even when the approval could not be taken back", async () => {
    const { output } = await runHook(BASH, [HELD]);

    expect(output.permissionDecisionReason).toContain(
      "Not done: approved, but it goes ahead only at 10:10 UTC"
    );
  });

  it("does not leave a withdrawn approval to the terminal's own prompt", async () => {
    const asking = { ...BASH, hook_event_name: "PermissionRequest" };

    const { output } = await runHook(asking, [HELD, HELD, WITHDRAWN]);

    expect(output.decision.behavior).toBe("deny");
  });
});
