import { describe, expect, it } from "vitest";
import { callTo, opencode, SHELL } from "./test-opencode.js";
import {
  APPROVED,
  APPROVED_WITH_CHANGES,
  decision,
  OUT_OF_SCOPE,
  refusal,
} from "./test-support.js";

describe("the OpenCode hook", () => {
  it("lets a command a person approved go ahead", async () => {
    const { answer, code } = await opencode([APPROVED]);

    expect(code).toBe(0);
    expect(answer).toEqual({ decision: "allow" });
  });

  it("blocks the call when a person denies, with the reason", async () => {
    const { answer } = await opencode([
      decision({ decision_note: "Not on main", status: "denied" }),
    ]);

    expect(answer.decision).toBe("deny");
    expect(answer.reason).toContain("denied (Not on main)");
  });

  it("blocks the call on an approval with changes", async () => {
    const { answer } = await opencode([APPROVED_WITH_CHANGES]);

    expect(answer.decision).toBe("deny");
  });

  it("blocks the call when the service cannot be reached", async () => {
    const { answer } = await opencode([refusal("internal")], [500]);

    expect(answer.decision).toBe("deny");
    expect(answer.reason).toContain("Could not reach");
  });

  it("blocks the call when the agent key may not ask about it", async () => {
    const { answer } = await opencode([OUT_OF_SCOPE], [403]);

    expect(answer.decision).toBe("deny");
  });

  it("blocks the call when nobody answered in time", async () => {
    const { answer } = await opencode([decision({ status: "expired" })]);

    expect(answer.decision).toBe("deny");
  });

  it("blocks a call it cannot read without asking", async () => {
    const { answer, api } = await opencode([APPROVED], [], { tool: "bash" });

    expect(answer.decision).toBe("deny");
    expect(api.calls).toEqual([]);
  });

  it("blocks a tool it cannot place when the MCP servers are unknown", async () => {
    const call = callTo("github_delete_repo", {}, null);

    const { answer, api } = await opencode([APPROVED], [], call);

    expect(answer.decision).toBe("deny");
    expect(api.calls).toEqual([]);
  });

  it("still asks about its own tools when the MCP servers are unknown", async () => {
    const { answer } = await opencode([APPROVED], [], callTo("bash", {}, null));

    expect(answer).toEqual({ decision: "allow" });
  });

  it.each(["read", "glob", "grep", "list", "todowrite", "question", "task"])(
    "lets %s, which only looks or plans, go ahead without asking",
    async (tool) => {
      const { answer, api } = await opencode([], [], callTo(tool, {}));

      expect(answer).toEqual({ decision: "allow" });
      expect(api.calls).toEqual([]);
    }
  );

  it("waits five minutes by default, ignoring a wait set for other clients", async () => {
    const { api } = await opencode([decision(), APPROVED], [], SHELL, {
      VARIANTGATE_HOOK_WAIT: "60",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 330 });
  });

  it("never waits longer than a day, whatever the setting", async () => {
    const { api } = await opencode([decision(), APPROVED], [], SHELL, {
      VARIANTGATE_OPENCODE_HOOK_WAIT: "2592000",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 86_430 });
  });

  it("waits as long as VARIANTGATE_OPENCODE_HOOK_WAIT says", async () => {
    const { api } = await opencode([decision(), APPROVED], [], SHELL, {
      VARIANTGATE_OPENCODE_HOOK_WAIT: "900",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 930 });
  });
});
