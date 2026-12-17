import { describe, expect, it } from "vitest";
import { addJsonHook, gates } from "./setup-json.js";
import { addTomlHook } from "./setup-toml.js";
import { START } from "./test-login.js";
import {
  BIN,
  bareFiles,
  CLAUDE_PATH,
  CODEX_PATH,
  connectedFiles,
  GEMINI_PATH,
  jsonAt,
  NPX_SCRIPT,
  SAVED_KEY,
  setupRun,
} from "./test-setup.js";
import { type FakeFiles, fakeFiles, SAVED_PATH } from "./test-system.js";
import { NPX_COMMAND } from "./version.js";

const WINDOWS_BIN = "C:\\npm/variantgate.cmd";
const WINDOWS = { env: { PATH: "C:\\npm;C:\\Windows" }, platform: "win32" };
const HOOK = /\bhook claude-code(?=\s|$)/u;
const SPEC = {
  command: "variantgate hook codex",
  npx: false,
  timeout: 180,
  windows: false,
};

function claudeWith(event: string, matcher: unknown) {
  const group = {
    hooks: [{ command: "variantgate hook claude-code" }],
    matcher,
  };
  return { [event]: [group] };
}

const NPX_HOOK = `${NPX_COMMAND} hook gemini`;

function geminiCommand(files: FakeFiles): string {
  return jsonAt(files, GEMINI_PATH).hooks.BeforeTool[0].hooks[0].command;
}

describe("variantgate setup never writes a hook that cannot start", () => {
  it("runs the hook through npx when variantgate is not installed", async () => {
    const files = fakeFiles({ [SAVED_PATH]: SAVED_KEY });

    await setupRun(["gemini"], files);

    expect(geminiCommand(files)).toContain(NPX_HOOK);
  });

  it("does not trust a folder that lasts only for one npx or project run", async () => {
    const files = connectedFiles({
      "/work/node_modules/.bin/variantgate": BIN,
    });

    await setupRun(["gemini"], files, {
      env: { PATH: "/work/node_modules/.bin" },
    });

    expect(geminiCommand(files)).toContain(NPX_HOOK);
  });

  it("runs the hook through npx on Windows, where the running file is never the shim", async () => {
    const shim = '"%dp0%\\node_modules\\@variantgate\\agent\\dist\\bin.js"';
    const files = fakeFiles({ [SAVED_PATH]: SAVED_KEY, [WINDOWS_BIN]: shim });

    const { out } = await setupRun(["gemini", "--print"], files, WINDOWS);

    expect(JSON.parse(out[0] ?? "").hooks.BeforeTool[0].hooks[0].command).toBe(
      `${NPX_COMMAND} hook gemini`
    );
  });

  it("counts a PATH folder it cannot read as one without the command", async () => {
    const { out } = await setupRun(["codex", "--print"], fakeFiles({}, true));

    expect(out[0]).toContain(`${NPX_COMMAND} hook codex`);
  });

  it("says what running the hook through npx means", async () => {
    const files = fakeFiles({ [SAVED_PATH]: SAVED_KEY });

    const { err } = await setupRun(["codex"], files, { script: NPX_SCRIPT });

    expect(files.stored.has(CODEX_PATH)).toBe(true);
    expect(err.join("\n")).toContain("Codex blocks the call");
    expect(err.join("\n")).toContain(
      'with "variantgate" in the hook\'s command'
    );
  });
});

describe("variantgate setup gives the hook the time it needs", () => {
  it("lengthens the timeout past a longer VARIANTGATE_HOOK_WAIT", async () => {
    const { files } = await setupRun(["codex"], connectedFiles(), {
      env: { VARIANTGATE_HOOK_WAIT: "300" },
    });

    expect(files.stored.get(CODEX_PATH)).toContain("timeout = 315\n");
  });

  it("leaves the Gemini CLI wait out on Windows, whose shells read no prefix", async () => {
    const { out } = await setupRun(["gemini", "--print"], fakeFiles(), WINDOWS);

    const [group] = JSON.parse(out[0] ?? "").hooks.BeforeTool;
    expect(group.hooks[0].command).toBe(NPX_HOOK);
  });
});

describe("a hook counts as there only when it gates shell commands", () => {
  it("does not count a hook for another tool or event", () => {
    expect(
      gates(claudeWith("PreToolUse", "Edit"), "PreToolUse", "Bash", HOOK)
    ).toBe(false);
    expect(
      gates(claudeWith("PostToolUse", "Bash"), "PreToolUse", "Bash", HOOK)
    ).toBe(false);
  });

  it("counts a hook with no matcher, or one that picks every tool", () => {
    expect(
      gates(claudeWith("PreToolUse", undefined), "PreToolUse", "Bash", HOOK)
    ).toBe(true);
    expect(
      gates(claudeWith("PreToolUse", "*"), "PreToolUse", "Bash", HOOK)
    ).toBe(true);
  });

  it("does not count a matcher that is not a pattern", () => {
    expect(
      gates(claudeWith("PreToolUse", "("), "PreToolUse", "Bash", HOOK)
    ).toBe(false);
    expect(gates(claudeWith("PreToolUse", 7), "PreToolUse", "Bash", HOOK)).toBe(
      false
    );
  });

  it("adds the hook beside one that only gates edits", async () => {
    const settings = JSON.stringify({
      hooks: claudeWith("PreToolUse", "Edit"),
    });

    const { files } = await setupRun(
      ["claude-code"],
      connectedFiles({ [CLAUDE_PATH]: settings })
    );

    expect(jsonAt(files, CLAUDE_PATH).hooks.PreToolUse).toHaveLength(2);
  });

  it("does not take a comment that mentions the Codex hook for the hook", () => {
    expect(addTomlHook("# TODO: hook codex\n", SPEC)).toHaveProperty("text");
  });

  it("does not take a hook in a group's other fields for the command", () => {
    const hooks = {
      PreToolUse: [{ hooks: [{ note: "hook claude-code" }, 3] }],
    };

    expect(gates(hooks, "PreToolUse", "Bash", HOOK)).toBe(false);
    expect(
      addJsonHook(JSON.stringify({ hooks }), "PreToolUse", {}, () => undefined)
    ).toHaveProperty("text");
  });
});

describe("variantgate setup when the hook is there already", () => {
  it("gives no undo line for a hook it did not add", async () => {
    const settings = JSON.stringify({
      hooks: {
        BeforeTool: [{ hooks: [{ command: "variantgate hook gemini" }] }],
      },
    });

    const { err } = await setupRun(
      ["gemini"],
      connectedFiles({ [GEMINI_PATH]: settings })
    );

    expect(err.join("\n")).not.toContain("To undo");
  });
});

describe("variantgate setup says where the hook's key comes from", () => {
  it("warns that a key only in this shell may not reach the agent", async () => {
    const { err } = await setupRun(["claude-code"], bareFiles(), {
      env: { VARIANTGATE_KEY: "gl_shell" },
    });

    expect(err[0]).toContain(
      "Using VARIANTGATE_KEY from this shell; no key is saved."
    );
  });

  it("warns the same when the saved key cannot be read", async () => {
    const { err } = await setupRun(["codex"], fakeFiles({}, true), {
      env: { VARIANTGATE_KEY: "gl_shell" },
    });

    expect(err[0]).toContain("no key is saved");
  });

  it("says a key saved for another API is replaced by the login", async () => {
    const { err } = await setupRun(["codex"], connectedFiles(), {
      env: { VARIANTGATE_API_URL: "http://localhost:8080" },
    });

    expect(err[0]).toBe(
      "The key saved for https://api.variantgate.com is not for http://localhost:8080; logging in replaces it."
    );
  });
});

describe("Claude Code matchers are read whole", () => {
  it("does not take part of a name for the name", () => {
    expect(
      gates(claudeWith("PreToolUse", "Bas"), "PreToolUse", "Bash", HOOK, true)
    ).toBe(false);
    expect(
      gates(
        claudeWith("PreToolUse", "Edit|Bash"),
        "PreToolUse",
        "Bash",
        HOOK,
        true
      )
    ).toBe(true);
  });

  it("matches a pattern against the whole name", () => {
    expect(
      gates(claudeWith("PreToolUse", "Ba.*"), "PreToolUse", "Bash", HOOK, true)
    ).toBe(true);
    expect(
      gates(claudeWith("PreToolUse", "a.h"), "PreToolUse", "Bash", HOOK, true)
    ).toBe(false);
  });
});

describe("logging in on the way to setup", () => {
  it("tells the person to run setup again, not login", async () => {
    const { err } = await setupRun(["codex"], bareFiles(), {
      replies: [START, [200, { status: "expired" }]],
    });

    expect(err.at(-1)).toContain("Run `variantgate setup codex` again.");
  });

  it("leaves out the login's own try-it line", async () => {
    const { err } = await setupRun(["codex"], bareFiles());

    expect(err.join("\n")).not.toContain("ask --action test.hello");
  });
});
