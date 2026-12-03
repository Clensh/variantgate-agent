import { describe, expect, it } from "vitest";
import { COPILOT_MATCHER, LOOK_ONLY_TOOLS } from "./hook-copilot.js";
import {
  APPROVED,
  APPROVED_WITH_CHANGES,
  decision,
  OUT_OF_SCOPE,
  refusal,
  runHook,
} from "./test-support.js";

const FINGERPRINTED = /^mcp\.long-[0-9a-f]{12}$/u;
const LONG_TOOL = /^tool\.long-[0-9a-f]{12}$/u;

/** A shell command, as Copilot CLI 1.0.114 sends it. */
const SHELL = {
  cwd: "/repo",
  sessionId: "66cc9fb7-9de2-47fb-8735-9a943ed56e7b",
  timestamp: 1_795_284_035_928,
  toolArgs: { command: "rm -rf build", description: "clean up" },
  toolCallId: "call_1",
  toolName: "bash",
};

/** An MCP tool: server `my-shop.eu`, tool `refund_order`. */
const MCP = {
  ...SHELL,
  toolArgs: { amount: 5, order: "A1" },
  toolName: "my-shop-eu-refund_order",
};

/** Runs the Copilot hook on `call` and returns the JSON object it printed. */
async function copilot(
  answers: Parameters<typeof runHook>[1],
  statuses: number[] = [],
  call: unknown = SHELL,
  env: Record<string, string | undefined> = {}
) {
  const run = await runHook(call, answers, statuses, "copilot", env);
  return { ...run, answer: JSON.parse(run.printed[0] ?? "null") };
}

describe("the Copilot CLI hook", () => {
  it("leaves a command a person approved to Copilot's own permissions", async () => {
    const { code, printed } = await copilot([APPROVED]);

    expect(code).toBe(0);
    expect(printed).toEqual([]);
  });

  it("never sends an allow, which would skip Copilot's --deny-tool rules", async () => {
    const { printed } = await copilot([APPROVED], [], MCP);

    expect(printed.join("")).not.toContain("allow");
  });

  it("denies a command a person denied, telling the agent why", async () => {
    const { answer } = await copilot([
      decision({ decision_note: "Not on main", status: "denied" }),
    ]);

    expect(answer.permissionDecision).toBe("deny");
    expect(answer.permissionDecisionReason).toContain("denied (Not on main)");
  });

  it("denies a command approved only with changes", async () => {
    const { answer } = await copilot([APPROVED_WITH_CHANGES]);

    expect(answer.permissionDecision).toBe("deny");
  });

  it("denies, never asks, when the service cannot be reached", async () => {
    const { answer } = await copilot([refusal("internal")], [500]);

    expect(answer.permissionDecision).toBe("deny");
    expect(answer.permissionDecisionReason).toContain("Could not reach");
  });

  it("denies a call the agent key may not ask about", async () => {
    const { answer } = await copilot([OUT_OF_SCOPE], [403]);

    expect(answer.permissionDecision).toBe("deny");
  });

  it("denies a command nobody answered in time", async () => {
    const { answer } = await copilot([decision({ status: "expired" })]);

    expect(answer.permissionDecision).toBe("deny");
  });

  it("waits 10 seconds by default, ignoring a wait set for other clients", async () => {
    const { api } = await copilot([decision(), APPROVED], [], SHELL, {
      VARIANTGATE_HOOK_WAIT: "120",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 40 });
  });

  it("follows its own wait setting", async () => {
    const { api } = await copilot([decision(), APPROVED], [], SHELL, {
      VARIANTGATE_COPILOT_HOOK_WAIT: "120",
    });

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 150 });
  });
});

describe("what the Copilot CLI hook asks", () => {
  it("sends the command and its folder, the session id only as the run", async () => {
    const { api } = await copilot([APPROVED]);
    const { run, ...rest } = api.calls[0]?.body ?? {};

    expect(rest).toMatchObject({
      action: "shell.run",
      details: { command: "rm -rf build", cwd: "/repo" },
      summary: "Run the command: rm -rf build",
    });
    expect(JSON.stringify(rest)).not.toContain("66cc9fb7");
    expect(run).toBe("copilot:66cc9fb7-9de2-47fb-8735-9a943ed56e7b");
  });

  it("asks about an MCP tool by Copilot's whole name for it", async () => {
    const { api } = await copilot([APPROVED], [], MCP);

    expect(api.calls[0]?.body).toMatchObject({
      action: "mcp.my-shop-eu-refund_order",
      details: { amount: 5, order: "A1" },
      summary: "Use the MCP tool my-shop-eu-refund_order",
    });
  });

  it.each([
    ["create", { file_text: "x", path: "a.txt" }, "file.write"],
    ["edit", { new_str: "b", old_str: "a", path: "a.txt" }, "file.edit"],
    ["web_fetch", { url: "https://example.com" }, "web.fetch"],
    ["powershell", { command: "dir" }, "shell.run"],
    ["task", { prompt: "go" }, "tool.task"],
    ["apply_patch", { input: "*** Begin Patch" }, "file.edit"],
  ])("names the %s tool %s", async (toolName, toolArgs, action) => {
    const { api } = await copilot([APPROVED], [], { toolArgs, toolName });

    expect(api.calls[0]?.body).toMatchObject({ action });
  });

  it("reads arguments sent as a JSON string", async () => {
    const call = { toolArgs: '{"command":"ls"}', toolName: "bash" };

    const { api } = await copilot([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({ details: { command: "ls" } });
  });

  it.each([
    ["a string that is not JSON", "ls -la", { arguments: "ls -la" }],
    ["a number", 7, { arguments: 7 }],
    ["nothing", undefined, {}],
  ])(
    "shows arguments sent as %s as they came",
    async (_what, toolArgs, details) => {
      const { api } = await copilot([APPROVED], [], {
        toolArgs,
        toolName: "bash",
      });

      expect(api.calls[0]?.body).toMatchObject({ details });
    }
  );

  it("shows the tool's own cwd, which is what the call acts on", async () => {
    const call = { ...MCP, toolArgs: { cwd: "/prod" } };

    const { api } = await copilot([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({ details: { cwd: "/prod" } });
  });

  it("keeps a long tool name apart from others by a fingerprint", async () => {
    const call = { toolArgs: {}, toolName: "x".repeat(300) };

    const { api } = await copilot([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      action: expect.stringMatching(LONG_TOOL),
    });
  });

  it("keeps a long MCP name apart from others by a fingerprint", async () => {
    const call = { toolArgs: {}, toolName: `shop-${"x".repeat(300)}` };

    const { api } = await copilot([APPROVED], [], call);

    expect(api.calls[0]?.body).toMatchObject({
      action: expect.stringMatching(FINGERPRINTED),
    });
  });
});

it.each([
  ["no JSON", "not json"],
  ["no tool name", { toolArgs: { command: "ls" } }],
  ["a blank tool name", { toolArgs: {}, toolName: " " }],
])("denies a call with %s without asking", async (_what, call) => {
  const { answer, api } = await copilot([APPROVED], [], call);

  expect(answer.permissionDecision).toBe("deny");
  expect(api.calls).toHaveLength(0);
});

describe("the matcher setup writes", () => {
  const picks = (tool: string) =>
    new RegExp(`^(?:${COPILOT_MATCHER})$`, "u").test(tool);

  it.each(["bash", "powershell", "create", "edit", "web_fetch", "task"])(
    "runs the hook for %s",
    (tool) => {
      expect(picks(tool)).toBe(true);
    }
  );

  it("runs the hook for every MCP tool, even one named like a look-only tool", () => {
    expect(picks("shop-view")).toBe(true);
  });

  it("runs the hook for a tool Copilot adds later", () => {
    expect(picks("delete_everything")).toBe(true);
  });

  it.each(LOOK_ONLY_TOOLS)("skips %s, which only looks", (tool) => {
    expect(picks(tool)).toBe(false);
  });
});

describe("the Copilot CLI hook without a key", () => {
  it("refuses the call and says how to add a key, so Copilot shows why", async () => {
    const { answer, code } = await copilot([], [], SHELL, {
      VARIANTGATE_CONFIG_DIR: "/nowhere",
      VARIANTGATE_KEY: undefined,
    });

    expect(code).toBe(0);
    expect(answer.permissionDecision).toBe("deny");
    expect(answer.permissionDecisionReason).toContain("VARIANTGATE_KEY");
  });
});
