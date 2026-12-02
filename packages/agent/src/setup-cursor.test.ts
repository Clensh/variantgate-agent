import { describe, expect, it } from "vitest";
import { MISTAKE_EXIT, type System } from "./command.js";
import { TARGETS } from "./setup-targets.js";
import {
  CLAUDE_PATH,
  CURSOR_PATH,
  connectedFiles,
  jsonAt,
  localHook,
  NPX_SCRIPT,
  setupRun,
} from "./test-setup.js";
import { NPX_COMMAND } from "./version.js";

const ENTRY = {
  command: `VARIANTGATE_CURSOR_HOOK_WAIT=120 ${localHook("cursor")}`,
  failClosed: true,
  timeout: 150,
};

describe("variantgate setup cursor", () => {
  it("gates every shell command and MCP call, blocking when the hook fails", async () => {
    const { files } = await setupRun(["cursor"]);

    expect(jsonAt(files, CURSOR_PATH)).toEqual({
      hooks: { beforeMCPExecution: [ENTRY], beforeShellExecution: [ENTRY] },
      version: 1,
    });
  });

  it("waits less when npx has to start the hook first", async () => {
    const { files } = await setupRun(["cursor"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    const [hook] = jsonAt(files, CURSOR_PATH).hooks.beforeShellExecution;
    expect(hook.command).toBe(
      `VARIANTGATE_CURSOR_HOOK_WAIT=100 ${NPX_COMMAND} hook cursor`
    );
  });

  it("says Cursor blocks the call when npx cannot start the hook", async () => {
    const { err } = await setupRun(["cursor"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    expect(err.join("\n")).toContain("Cursor blocks the call");
  });

  it("writes no wait prefix on Windows, whose PowerShell reads none", async () => {
    const { files } = await setupRun(["cursor"], connectedFiles(), {
      platform: "win32",
    });

    const [hook] = jsonAt(files, CURSOR_PATH).hooks.beforeShellExecution;
    expect(hook.command).toBe(`${NPX_COMMAND} hook cursor`);
  });

  it("keeps the hooks already there", async () => {
    const mine = { command: "./hooks/audit.sh" };
    const before = { hooks: { beforeShellExecution: [mine] }, version: 1 };

    const { files } = await setupRun(
      ["cursor"],
      connectedFiles({ [CURSOR_PATH]: JSON.stringify(before) })
    );

    const after = jsonAt(files, CURSOR_PATH).hooks.beforeShellExecution;
    expect(after).toEqual([mine, ENTRY]);
  });

  it("adds only the event that lacks the hook", async () => {
    const before = { hooks: { beforeShellExecution: [ENTRY] }, version: 1 };

    const { files } = await setupRun(
      ["cursor"],
      connectedFiles({ [CURSOR_PATH]: JSON.stringify(before) })
    );

    const { hooks } = jsonAt(files, CURSOR_PATH);
    expect(hooks.beforeShellExecution).toEqual([ENTRY]);
    expect(hooks.beforeMCPExecution).toEqual([ENTRY]);
  });

  it("changes nothing when both events run the hook", async () => {
    const text = JSON.stringify({
      hooks: { beforeMCPExecution: [ENTRY], beforeShellExecution: [ENTRY] },
      version: 1,
    });

    const { err, files } = await setupRun(
      ["cursor"],
      connectedFiles({ [CURSOR_PATH]: text })
    );

    expect(files.stored.get(CURSOR_PATH)).toBe(text);
    expect(err.join("\n")).toContain("already runs the VariantGate hook");
  });
});

describe("variantgate setup cursor, with a hook already there", () => {
  it("adds no second entry beside one with a matcher, and says so", async () => {
    const some = { ...ENTRY, matcher: "rm " };
    const before = {
      hooks: { beforeMCPExecution: [ENTRY], beforeShellExecution: [some] },
      version: 1,
    };
    const text = JSON.stringify(before);

    const { err, files } = await setupRun(
      ["cursor"],
      connectedFiles({ [CURSOR_PATH]: text })
    );

    expect(files.stored.get(CURSOR_PATH)).toBe(text);
    expect(err.join("\n")).toContain("only the commands it picks");
  });

  it("says so when it adds one event beside an entry that fails open", async () => {
    const open = { command: localHook("cursor") };
    const before = { hooks: { beforeShellExecution: [open] }, version: 1 };

    const { err, files } = await setupRun(
      ["cursor"],
      connectedFiles({ [CURSOR_PATH]: JSON.stringify(before) })
    );

    expect(jsonAt(files, CURSOR_PATH).hooks.beforeMCPExecution).toEqual([
      ENTRY,
    ]);
    expect(err.join("\n")).toContain('no "failClosed": true');
  });

  it("says when the hook there lets a failed call run", async () => {
    const open = { command: localHook("cursor") };
    const text = JSON.stringify({
      hooks: { beforeMCPExecution: [open], beforeShellExecution: [open] },
      version: 1,
    });

    const { err } = await setupRun(
      ["cursor"],
      connectedFiles({ [CURSOR_PATH]: text })
    );

    expect(err.join("\n")).toContain('no "failClosed": true');
  });

  it.each(["Bash", "*", "Bash|Edit", "mcp__.*"])(
    "warns that Claude Code's hook for %s would ask about each command again",
    async (matcher) => {
      const claude = JSON.stringify({
        hooks: {
          PreToolUse: [
            { hooks: [{ command: localHook("claude-code") }], matcher },
          ],
        },
      });

      const { err } = await setupRun(
        ["cursor"],
        connectedFiles({ [CLAUDE_PATH]: claude })
      );

      expect(err.join("\n")).toContain("asked about twice");
    }
  );
});

it("gives no warning for Claude Code's questions-only hook, which Cursor skips", async () => {
  const claude = JSON.stringify({
    hooks: {
      PermissionRequest: [
        { hooks: [{ command: localHook("claude-code") }], matcher: "Bash" },
      ],
    },
  });

  const { err } = await setupRun(
    ["cursor"],
    connectedFiles({ [CLAUDE_PATH]: claude })
  );

  expect(err.join("\n")).not.toContain("asked about twice");
});

describe("variantgate setup cursor, with a file it cannot read safely", () => {
  it("refuses a version it does not know", async () => {
    const before = JSON.stringify({ hooks: {}, version: 2 });

    const { code, err, files } = await setupRun(
      ["cursor"],
      connectedFiles({ [CURSOR_PATH]: before })
    );

    expect(code).toBe(MISTAKE_EXIT);
    expect(files.stored.get(CURSOR_PATH)).toBe(before);
    expect(err[0]).toContain('its "version" is 2, not 1');
  });

  it("refuses a file with comments", async () => {
    const before = '{\n  // mine\n  "version": 1\n}';

    const { code, files } = await setupRun(
      ["cursor"],
      connectedFiles({ [CURSOR_PATH]: before })
    );

    expect(code).toBe(MISTAKE_EXIT);
    expect(files.stored.get(CURSOR_PATH)).toBe(before);
  });

  it("refuses hooks that are not an object", async () => {
    const before = JSON.stringify({ hooks: [], version: 1 });

    const { err, files } = await setupRun(
      ["cursor"],
      connectedFiles({ [CURSOR_PATH]: before })
    );

    expect(files.stored.get(CURSOR_PATH)).toBe(before);
    expect(err[0]).toContain('its "hooks" is not an object');
  });

  it("refuses an event that is not a list", async () => {
    const before = JSON.stringify({ hooks: { beforeMCPExecution: {} } });

    const { code, files } = await setupRun(
      ["cursor"],
      connectedFiles({ [CURSOR_PATH]: before })
    );

    expect(code).toBe(MISTAKE_EXIT);
    expect(files.stored.get(CURSOR_PATH)).toBe(before);
  });

  it("prints the whole hooks file with --print", async () => {
    const { out } = await setupRun(["cursor", "--print"]);

    expect(JSON.parse(out[0] ?? "")).toMatchObject({ version: 1 });
  });
});

it("gives no warning when Claude Code's settings cannot be read", async () => {
  const system = {
    env: {},
    files: { read: () => Promise.reject(new Error("permission denied")) },
    home: "/home/ada",
  } as unknown as System;

  expect(await TARGETS.cursor.warning?.(system)).toBeUndefined();
});
