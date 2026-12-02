import { describe, expect, it } from "vitest";
import type { System } from "./command.js";
import { TARGETS } from "./setup-targets.js";
import {
  CURSOR_PATH,
  connectedFiles,
  localHook,
  setupRun,
} from "./test-setup.js";

const ENTRY = {
  command: `VARIANTGATE_CURSOR_HOOK_WAIT=120 ${localHook("cursor")}`,
  failClosed: true,
  timeout: 150,
};

describe("variantgate setup claude-code, beside Cursor's hook", () => {
  it("warns that Cursor would ask about each command twice", async () => {
    const cursorHooks = JSON.stringify({
      hooks: { beforeShellExecution: [ENTRY] },
      version: 1,
    });

    const { err } = await setupRun(
      ["claude-code"],
      connectedFiles({ [CURSOR_PATH]: cursorHooks })
    );

    expect(err.join("\n")).toContain("in Cursor each shell command");
  });

  it.each([
    ["no hooks file", undefined],
    ["hooks that are not an object", '{"hooks":[]}'],
  ])("gives no warning with %s", async (_what, text) => {
    const stored: Record<string, string> =
      text === undefined ? {} : { [CURSOR_PATH]: text };

    const { err } = await setupRun(["claude-code"], connectedFiles(stored));

    expect(err.join("\n")).not.toContain("in Cursor each shell command");
  });

  it("gives no warning when Claude Code's settings are elsewhere", async () => {
    const cursorHooks = JSON.stringify({
      hooks: { beforeShellExecution: [ENTRY] },
    });

    const { err } = await setupRun(
      ["claude-code"],
      connectedFiles({ [CURSOR_PATH]: cursorHooks }),
      { env: { CLAUDE_CONFIG_DIR: "/work/claude" } }
    );

    expect(err.join("\n")).not.toContain("in Cursor each shell command");
  });

  it("gives no warning when Cursor's hooks cannot be read", async () => {
    const system = {
      env: {},
      files: { read: () => Promise.reject(new Error("permission denied")) },
      home: "/home/ada",
    } as unknown as System;

    expect(await TARGETS["claude-code"].warning?.(system)).toBeUndefined();
  });
});
