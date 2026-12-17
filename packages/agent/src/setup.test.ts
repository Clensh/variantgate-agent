import { describe, expect, it } from "vitest";
import { APPROVED_EXIT, MISTAKE_EXIT, NOT_APPROVED_EXIT } from "./command.js";
import { START } from "./test-login.js";
import {
  bareFiles,
  CLAUDE_PATH,
  CODEX_PATH,
  connectedFiles,
  GEMINI_PATH,
  jsonAt,
  localHook,
  NPX_SCRIPT,
  setupRun,
} from "./test-setup.js";
import { SAVED_PATH } from "./test-system.js";
import { NPX_COMMAND } from "./version.js";

const CLAUDE_HOOK = {
  hooks: [{ command: localHook("claude-code"), timeout: 180, type: "command" }],
  matcher: "Bash",
};

describe("variantgate setup", () => {
  it("adds the Claude Code hook to a computer with no settings yet", async () => {
    const { code, files } = await setupRun(["claude-code"]);

    expect(code).toBe(APPROVED_EXIT);
    expect(jsonAt(files, CLAUDE_PATH)).toEqual({
      hooks: { PreToolUse: [CLAUDE_HOOK] },
    });
  });

  it("keeps everything else in the Claude Code settings", async () => {
    const settings = {
      hooks: { PreToolUse: [{ matcher: "Edit" }] },
      model: "x",
    };

    const { files } = await setupRun(
      ["claude-code"],
      connectedFiles({ [CLAUDE_PATH]: JSON.stringify(settings) })
    );

    expect(jsonAt(files, CLAUDE_PATH)).toEqual({
      hooks: { PreToolUse: [{ matcher: "Edit" }, CLAUDE_HOOK] },
      model: "x",
    });
  });

  it("keeps the settings as they were in a file beside them", async () => {
    const before = '{ "model": "x" }';

    const { err, files } = await setupRun(
      ["claude-code"],
      connectedFiles({ [CLAUDE_PATH]: before })
    );

    const kept = `${CLAUDE_PATH}.${Date.parse("2026-11-21T10:00:00Z")}.bak`;
    expect(files.stored.get(kept)).toBe(before);
    expect(err).toContain(`Saved the file as it was in ${kept}.`);
  });

  it("writes settings files only their owner can read", async () => {
    const { files } = await setupRun(
      ["claude-code"],
      connectedFiles({ [CLAUDE_PATH]: "{}" })
    );

    expect(files.writes.map(([, mode]) => mode)).toEqual([0o600, 0o600]);
  });

  it("changes nothing when the hook is there already", async () => {
    const settings = JSON.stringify({
      hooks: {
        PermissionRequest: [
          { hooks: [{ command: "variantgate hook claude-code" }] },
        ],
      },
    });

    const { code, err, files } = await setupRun(
      ["claude-code"],
      connectedFiles({ [CLAUDE_PATH]: settings })
    );

    expect(code).toBe(APPROVED_EXIT);
    expect(files.writes).toEqual([]);
    expect(err[0]).toContain("already runs the VariantGate hook");
  });

  it("uses the folder CLAUDE_CONFIG_DIR names", async () => {
    const { files } = await setupRun(["claude-code"], connectedFiles(), {
      env: { CLAUDE_CONFIG_DIR: "/work/claude" },
    });

    expect(files.stored.has("/work/claude/settings.json")).toBe(true);
  });

  it("runs the hook through the same npx version when it came through npx", async () => {
    const { files } = await setupRun(["claude-code"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    const [hook] = jsonAt(files, CLAUDE_PATH).hooks.PreToolUse[0].hooks;
    expect(hook.command).toBe(`${NPX_COMMAND} hook claude-code`);
  });

  it("adds the Gemini CLI hook for shell commands, writes and edits", async () => {
    const { files } = await setupRun(["gemini"]);

    const [group] = jsonAt(files, GEMINI_PATH).hooks.BeforeTool;
    expect(group.matcher).toBe("^(run_shell_command|write_file|replace)$");
    expect(group.hooks[0]).toMatchObject({
      command: `VARIANTGATE_GEMINI_HOOK_WAIT=120 ${localHook("gemini")}`,
      timeout: 150_000,
    });
  });

  it("appends the Codex hook to the end of config.toml", async () => {
    const before = 'model = "gpt-5"\n[mcp_servers.x]\ncommand = "x"';

    const { files } = await setupRun(
      ["codex"],
      connectedFiles({ [CODEX_PATH]: before })
    );

    const after = files.stored.get(CODEX_PATH) ?? "";
    expect(after.startsWith(`${before}\n\n# Added by variantgate setup`)).toBe(
      true
    );
    expect(after).toContain(
      `command = ${JSON.stringify(localHook("codex"))}\ntimeout = 180\nonFailure = "block"\n`
    );
  });

  it("warns about an existing Codex hook without rewriting it", async () => {
    const old =
      '[[hooks.PreToolUse]]\n[[hooks.PreToolUse.hooks]]\ncommand = "variantgate hook codex"';
    const { files, err } = await setupRun(
      ["codex"],
      connectedFiles({ [CODEX_PATH]: old }),
      { script: NPX_SCRIPT }
    );

    expect(files.writes).toEqual([]);
    expect(err.join("\n")).toContain('onFailure = "block"');
    expect(err.join("\n")).not.toContain("Codex blocks the call");
  });

  it("tells Codex users to trust the hook first", async () => {
    const { err } = await setupRun(["codex"]);

    expect(err.join("\n")).toContain("trust the new hook under /hooks");
  });

  it("points at the hosted inbox and says how to undo it", async () => {
    const { err } = await setupRun(["claude-code"]);

    expect(err.join("\n")).toContain("https://variantgate.com/inbox");
    expect(err.at(-1)).toContain(
      `remove every entry that runs ${localHook("claude-code")} from ${CLAUDE_PATH}`
    );
  });

  it("does not name the hosted inbox for another API", async () => {
    const { err } = await setupRun(["claude-code"], connectedFiles(), {
      env: {
        VARIANTGATE_API_URL: "http://localhost:8080",
        VARIANTGATE_KEY: "gl_x",
      },
    });

    expect(err.join("\n")).not.toContain("https://variantgate.com/inbox");
  });

  it("logs in first when no key is saved, then adds the hook", async () => {
    const { code, err, files } = await setupRun(["claude-code"], bareFiles());

    expect(code).toBe(APPROVED_EXIT);
    expect(err[0]).toContain("not connected to VariantGate yet");
    expect(files.stored.has(SAVED_PATH)).toBe(true);
    expect(files.stored.has(CLAUDE_PATH)).toBe(true);
  });

  it("leaves the settings alone when the login is denied", async () => {
    const { code, files } = await setupRun(["claude-code"], bareFiles(), {
      replies: [START, [200, { status: "denied" }]],
    });

    expect(code).toBe(NOT_APPROVED_EXIT);
    expect(files.stored.has(CLAUDE_PATH)).toBe(false);
  });

  it("only prints the entry with --print", async () => {
    const { code, files, out } = await setupRun(
      ["codex", "--print"],
      bareFiles()
    );

    expect(code).toBe(APPROVED_EXIT);
    expect(out[0]).toContain("[[hooks.PreToolUse]]");
    expect(out[0]).toContain('onFailure = "block"');
    expect(files.writes).toEqual([]);
  });

  it("refuses a settings file that is a link, and prints the entry instead", async () => {
    const files = connectedFiles({ [CLAUDE_PATH]: "{}" });
    files.links.add(CLAUDE_PATH);

    const { code, err, out } = await setupRun(["claude-code"], files);

    expect(code).toBe(MISTAKE_EXIT);
    expect(err[0]).toContain("is a link to another file");
    expect(JSON.parse(out[0] ?? "")).toEqual({
      hooks: { PreToolUse: [CLAUDE_HOOK] },
    });
  });
});

describe("variantgate setup, called wrongly", () => {
  it("asks which agent or MCP client to set up", async () => {
    const { code, err } = await setupRun([]);

    expect(code).toBe(MISTAKE_EXIT);
    expect(err[0]).toContain(
      'Name the agent: "claude-code", "codex", "gemini", "cursor", "copilot", "cline", "opencode", "qwen-code", "kilo", "droid", "amp", "crush" or "pi". Or name the MCP client: "claude-desktop", "vscode", or "mcp" with --file.'
    );
  });

  it("refuses a second agent", async () => {
    const { code, err } = await setupRun(["codex", "gemini"]);

    expect(code).toBe(MISTAKE_EXIT);
    expect(err[0]).toContain('Unexpected "gemini".');
  });

  it("prints the Gemini CLI entry as JSON", async () => {
    const { out } = await setupRun(["gemini", "--print"]);

    expect(Object.keys(JSON.parse(out[0] ?? "").hooks)).toEqual(["BeforeTool"]);
  });
});

describe("variantgate setup, with settings it cannot read safely", () => {
  it("leaves Gemini CLI settings with comments alone", async () => {
    const before = '{\n  // my theme\n  "theme": "dark"\n}';

    const { code, err, files } = await setupRun(
      ["gemini"],
      connectedFiles({ [GEMINI_PATH]: before })
    );

    expect(code).toBe(MISTAKE_EXIT);
    expect(files.stored.get(GEMINI_PATH)).toBe(before);
    expect(err[0]).toContain("it is not plain JSON (it may hold comments)");
  });
});
