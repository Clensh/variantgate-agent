import { afterEach, describe, expect, it, vi } from "vitest";
import { type Io, main } from "./cli.js";
import { requestFor } from "./hook-request.js";
import {
  APPROVED,
  decision,
  fakeApi,
  refusal,
  runHook,
} from "./test-support.js";
import { fakeSystem } from "./test-system.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("the Claude Code hook, when Cursor runs it", () => {
  const shell = {
    cursor_version: "2026.11.19",
    hook_event_name: "PreToolUse",
    tool_input: { command: "rm -rf build" },
    tool_name: "Shell",
  };

  it("names Cursor's Shell tool shell.run", async () => {
    const { api } = await runHook(shell, [APPROVED]);

    expect(api.calls[0]?.body).toMatchObject({ action: "shell.run" });
  });

  it("names Cursor as the agent", async () => {
    const agents: string[] = [];
    const api = fakeApi([APPROVED]);
    const io: Io = {
      ...fakeSystem({ VARIANTGATE_KEY: "gl_test" }),
      client: (_url, _key, agent) => {
        agents.push(agent);
        return api.client;
      },
      run: () => Promise.resolve(0),
      stderr: () => undefined,
      stdin: () => Promise.resolve(JSON.stringify(shell)),
      stdout: () => undefined,
    };

    await main(["hook", "claude-code"], io);

    expect(agents).toEqual(["cursor"]);
  });

  it("keeps to Cursor's wait, not Claude Code's", async () => {
    const { api } = await runHook(
      shell,
      [decision(), APPROVED],
      [],
      "claude-code",
      {
        VARIANTGATE_HOOK_WAIT: "120",
      }
    );

    expect(api.calls[0]?.body).toMatchObject({ ttl_seconds: 70 });
  });

  it("denies, never asks, when the service cannot be reached", async () => {
    const { output } = await runHook(shell, [refusal("internal")], [500]);

    expect(output.permissionDecision).toBe("deny");
  });

  it("denies, never asks, when Cursor sends no call in time", async () => {
    vi.useFakeTimers();
    const out: string[] = [];
    const io: Io = {
      ...fakeSystem({ CURSOR_VERSION: "2026.11.19", VARIANTGATE_KEY: "k" }),
      run: () => Promise.resolve(0),
      stderr: () => undefined,
      stdin: () => new Promise<string>(() => undefined),
      stdout: (line) => out.push(line),
    };
    const done = main(["hook", "claude-code"], io);
    await vi.advanceTimersByTimeAsync(6000);
    await done;

    const answer = JSON.parse(out[0] ?? "null").hookSpecificOutput;
    expect(answer.permissionDecision).toBe("deny");
  });

  it("asks about a Claude Code question with no key only at the terminal", async () => {
    const question = {
      hook_event_name: "PermissionRequest",
      tool_name: "AskUserQuestion",
    };
    const { code, printed } = await runHook(question, [], [], "claude-code", {
      VARIANTGATE_KEY: undefined,
    });

    expect(code).toBe(0);
    expect(printed).toEqual([]);
  });

  it("escapes dots in a Claude Code MCP name, so two never share an action", () => {
    const call = { tool_input: {}, tool_name: "mcp__shop.admin__refund" };

    expect(requestFor(call).action).toBe("mcp.shop%2Eadmin.refund");
  });

  it("leaves a Shell tool outside Cursor under its own name", () => {
    const call = { tool_input: {}, tool_name: "Shell" };

    expect(requestFor(call).action).toBe("tool.shell");
  });
});
