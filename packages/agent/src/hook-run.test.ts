import { describe, expect, it } from "vitest";
import { printable } from "./hook-answer.js";
import type { HookClient } from "./hook-request.js";
import { RUN_STOPPED } from "./run.js";
import { SHELL as CLINE_SHELL } from "./test-cline.js";
import { SHELL as OPENCODE_SHELL } from "./test-opencode.js";
import { APPROVED, runHook } from "./test-support.js";

/** A shell command in Claude Code's shape, from session `s1`. */
const BASH = {
  hook_event_name: "PreToolUse",
  session_id: "s1",
  tool_input: { command: "rm -rf build" },
  tool_name: "Bash",
};
const CURSOR_SHELL = {
  command: "rm -rf build",
  conversation_id: "c-9",
  generation_id: "g-1",
  hook_event_name: "beforeShellExecution",
};
const COPILOT_SHELL = {
  sessionId: "66cc9fb7",
  toolArgs: { command: "rm -rf build" },
  toolName: "bash",
};
const WITH_SESSION = {
  opencode: { ...OPENCODE_SHELL.opencode, sessionID: "ses_1" },
};
const GEMINI_SHELL = { ...BASH, tool_name: "run_shell_command" };
const RUN_STOPPED_ANSWER = {
  error: { code: "run_stopped", message: "a person stopped this run" },
};

/** Each hook, a call it asks about, and the run that call belongs to. */
const CASES: [HookClient, unknown, string][] = [
  ["claude-code", BASH, "claude-code:s1"],
  ["codex", BASH, "codex:s1"],
  ["gemini", GEMINI_SHELL, "gemini:s1"],
  ["qwen-code", GEMINI_SHELL, "qwen-code:s1"],
  ["droid", { ...BASH, tool_name: "Execute" }, "droid:s1"],
  ["cursor", CURSOR_SHELL, "cursor:c-9"],
  ["copilot", COPILOT_SHELL, "copilot:66cc9fb7"],
  ["cline", CLINE_SHELL, "cline:conv_1795294984229_jh3s94g"],
  ["opencode", WITH_SESSION, "opencode:ses_1"],
  ["kilo", WITH_SESSION, "kilo:ses_1"],
];

/** The run the hook of `kind` sent with `call`, with `env` set. */
async function runSent(kind: string, call: unknown, env = {}) {
  const { api } = await runHook(call, [APPROVED], [], kind, env);
  return api.calls[0]?.body?.run;
}

describe("the run a hook sends", () => {
  it.each(CASES)(
    "names the %s session it came from",
    async (kind, call, run) => {
      expect(await runSent(kind, call)).toBe(run);
    }
  );

  it("names Cursor when Cursor runs the Claude Code hook", async () => {
    const call = { ...BASH, conversation_id: "c-9", cursor_version: "2.1" };

    expect(await runSent("claude-code", call)).toBe("cursor:c-9");
  });

  it("names Copilot when Copilot CLI runs the Claude Code hook", async () => {
    const env = { COPILOT_CLI: "1", COPILOT_HOOK_DEPTH: "1" };

    expect(await runSent("claude-code", BASH, env)).toBe("copilot:s1");
  });

  it("falls back to Cursor's reply id without a chat id", async () => {
    const call = { ...CURSOR_SHELL, conversation_id: undefined };

    expect(await runSent("cursor", call)).toBe("cursor:g-1");
  });

  it("is left out when the client sends no session", async () => {
    const { api } = await runHook({ ...BASH, session_id: "" }, [APPROVED]);

    expect(api.calls[0]?.body).not.toHaveProperty("run");
  });

  it("is VARIANTGATE_RUN when that is set", async () => {
    const env = { VARIANTGATE_RUN: "nightly-42" };

    expect(await runSent("claude-code", BASH, env)).toBe("nightly-42");
  });

  it("keeps only the characters the API accepts, and at most 200", async () => {
    const call = { ...BASH, session_id: `a b/${"x".repeat(300)}` };

    const run = await runSent("claude-code", call);

    expect(run).toBe(`claude-code:a_b_${"x".repeat(184)}`);
  });
});

describe("a hook in a run a person stopped", () => {
  it.each(CASES)(
    "refuses the %s call and says not to retry",
    async (kind, call) => {
      const { printed } = await runHook(
        call,
        [RUN_STOPPED_ANSWER],
        [409],
        kind
      );

      const expected = printable(kind, false, "deny", RUN_STOPPED);
      expect(JSON.parse(printed[0] ?? "null")).toEqual(expected);
    }
  );

  it("refuses a Claude Code permission request too", async () => {
    const call = { ...BASH, hook_event_name: "PermissionRequest" };

    const { printed } = await runHook(call, [RUN_STOPPED_ANSWER], [409]);

    expect(JSON.parse(printed[0] ?? "null")).toEqual(
      printable("claude-code", true, "deny", RUN_STOPPED)
    );
  });
});
