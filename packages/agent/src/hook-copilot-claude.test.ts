import { describe, expect, it } from "vitest";
import { type Io, main } from "./cli.js";
import {
  APPROVED,
  decision,
  fakeApi,
  refusal,
  runHook,
} from "./test-support.js";
import { fakeSystem } from "./test-system.js";

/** A project's .claude/settings.json hook, as Copilot CLI runs it. */
const SHELL = {
  hook_event_name: "PreToolUse",
  session_id: "c047bf4d",
  tool_input: { command: "rm -rf build" },
  tool_name: "Bash",
};
const UNDER_COPILOT = { COPILOT_CLI: "1", COPILOT_HOOK_DEPTH: "1" };

describe("the Claude Code hook, when Copilot CLI runs it", () => {
  it("denies, never asks, when the service cannot be reached", async () => {
    const { output } = await runHook(
      SHELL,
      [refusal("internal")],
      [500],
      "claude-code",
      UNDER_COPILOT
    );

    expect(output.permissionDecision).toBe("deny");
  });

  it("answers nothing on an approval, which Copilot would read as leave to skip --deny-tool", async () => {
    const { printed } = await runHook(
      SHELL,
      [APPROVED],
      [],
      "claude-code",
      UNDER_COPILOT
    );

    expect(printed).toEqual([]);
  });

  it("keeps to Copilot's wait, not Claude Code's", async () => {
    const env = { ...UNDER_COPILOT, VARIANTGATE_HOOK_WAIT: "100" };

    const { api } = await runHook(
      SHELL,
      [decision(), APPROVED],
      [],
      "claude-code",
      env
    );

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 40 });
  });

  it("asks as usual in a Claude Code started from Copilot's shell", async () => {
    const { output } = await runHook(
      SHELL,
      [refusal("internal")],
      [500],
      "claude-code",
      { COPILOT_CLI: "1" }
    );

    expect(output.permissionDecision).toBe("ask");
  });

  it("names Copilot CLI as the agent", async () => {
    const agents: string[] = [];
    const api = fakeApi([APPROVED]);
    const io: Io = {
      ...fakeSystem({ ...UNDER_COPILOT, VARIANTGATE_KEY: "gl_test" }),
      client: (_url, _key, agent) => {
        agents.push(agent);
        return api.client;
      },
      run: () => Promise.resolve(0),
      stderr: () => undefined,
      stdin: () => Promise.resolve(JSON.stringify(SHELL)),
      stdout: () => undefined,
    };

    await main(["hook", "claude-code"], io);

    expect(agents).toEqual(["copilot"]);
  });
});
