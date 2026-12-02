import { describe, expect, it } from "vitest";
import { MISTAKE_EXIT, type System } from "./command.js";
import { COPILOT_MATCHER } from "./hook-copilot.js";
import { TARGETS } from "./setup-targets.js";
import {
  COPILOT_PATH,
  connectedFiles,
  jsonAt,
  localHook,
  NPX_SCRIPT,
  setupRun,
} from "./test-setup.js";
import { fakeFiles, fakeSystem } from "./test-system.js";
import { NPX_COMMAND } from "./version.js";

const SETTINGS = "/home/ada/.copilot/settings.json";
const ENTRY = {
  command: localHook("copilot"),
  env: { VARIANTGATE_COPILOT_HOOK_WAIT: "120" },
  matcher: COPILOT_MATCHER,
  timeoutSec: 150,
  type: "command",
};

/** Runs setup copilot with Copilot's files already holding `stored`. */
function setupWith(stored: Record<string, string>) {
  return setupRun(["copilot"], connectedFiles(stored));
}

describe("variantgate setup copilot", () => {
  it("gates every tool but the look-only ones, with time to wait for a person", async () => {
    const { files } = await setupRun(["copilot"]);

    expect(jsonAt(files, COPILOT_PATH)).toEqual({
      hooks: { preToolUse: [ENTRY] },
      version: 1,
    });
  });

  it("waits less when npx has to start the hook first", async () => {
    const { files } = await setupRun(["copilot"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    const [hook] = jsonAt(files, COPILOT_PATH).hooks.preToolUse;
    expect(hook).toMatchObject({
      command: `${NPX_COMMAND} hook copilot`,
      env: { VARIANTGATE_COPILOT_HOOK_WAIT: "100" },
    });
  });

  it("puts the file under COPILOT_HOME when it is set", async () => {
    const { files } = await setupRun(["copilot"], connectedFiles(), {
      env: { COPILOT_HOME: "/work/copilot" },
    });

    expect(files.stored.has("/work/copilot/hooks/variantgate.json")).toBe(true);
  });

  it("keeps the hooks already in the file", async () => {
    const mine = { command: "./audit.sh", type: "command" };
    const before = { hooks: { preToolUse: [mine] }, version: 1 };

    const { files } = await setupWith({
      [COPILOT_PATH]: JSON.stringify(before),
    });

    expect(jsonAt(files, COPILOT_PATH).hooks.preToolUse).toEqual([mine, ENTRY]);
  });

  it("adds nothing when the hook is there already", async () => {
    const before = JSON.stringify({
      hooks: { preToolUse: [ENTRY] },
      version: 1,
    });

    const { err, files } = await setupWith({ [COPILOT_PATH]: before });

    expect(files.stored.get(COPILOT_PATH)).toBe(before);
    expect(err.join("\n")).toContain("Nothing to change");
  });

  it.each([
    ["JSON with comments", "// mine\n{}"],
    ["hooks that are not an object", '{"hooks":[]}'],
    ["a preToolUse that is not a list", '{"hooks":{"preToolUse":{}}}'],
  ])(
    "leaves alone a file with %s, printing the entry",
    async (_what, before) => {
      const { code, files, out } = await setupWith({ [COPILOT_PATH]: before });

      expect(code).toBe(MISTAKE_EXIT);
      expect(files.stored.get(COPILOT_PATH)).toBe(before);
      expect(JSON.parse(out.join("\n")).hooks.preToolUse[0].matcher).toBe(
        COPILOT_MATCHER
      );
    }
  );

  it("refuses a file of another version", async () => {
    const before = JSON.stringify({ hooks: {}, version: 2 });

    const { code, files } = await setupWith({ [COPILOT_PATH]: before });

    expect(code).toBe(MISTAKE_EXIT);
    expect(files.stored.get(COPILOT_PATH)).toBe(before);
  });
});

describe("notes on a VariantGate hook already in Copilot's hooks", () => {
  const noteFor = async (entry: Record<string, unknown>) => {
    const file = {
      hooks: { preToolUse: [{ ...ENTRY, ...entry }] },
      version: 1,
    };
    const { err } = await setupWith({ [COPILOT_PATH]: JSON.stringify(file) });
    return err.join("\n");
  };

  it("says when its matcher leaves out shell commands", async () => {
    expect(await noteFor({ matcher: "create|edit" })).toContain("leaves out");
  });

  it("says when its matcher leaves out MCP tools", async () => {
    expect(await noteFor({ matcher: "bash|powershell|create|edit" })).toContain(
      "leaves out"
    );
  });

  it("says when it may wait past its timeout, which lets the call run", async () => {
    expect(await noteFor({ timeoutSec: 60 })).toContain("runs out of time");
  });

  it("says when it relies on Copilot's 30 second default with a long wait", async () => {
    const { timeoutSec: _left, ...noTimeout } = ENTRY;

    expect(await noteFor({ ...noTimeout, timeoutSec: undefined })).toContain(
      "runs out of time"
    );
  });

  it("reads the hook's own 10 second wait when the entry sets none", async () => {
    const note = await noteFor({
      env: undefined,
      timeout: 20,
      timeoutSec: undefined,
    });

    expect(note).toContain("runs out of time");
  });

  it("says nothing about the entry setup writes", async () => {
    expect(await noteFor({})).not.toContain("leaves out");
  });
});

describe("warnings about Copilot's settings.json", () => {
  const warningWith = (settings: unknown) =>
    TARGETS.copilot.warning?.({
      ...fakeSystem(),
      files: fakeFiles({ [SETTINGS]: JSON.stringify(settings) }),
    });

  it("warns that disableAllHooks turns the hook off", async () => {
    expect(await warningWith({ disableAllHooks: true })).toContain(
      "runs no hook"
    );
  });

  it("warns when settings.json runs the hook too, which would ask twice", async () => {
    const hooks = { preToolUse: [ENTRY] };

    expect(await warningWith({ hooks })).toContain("asked about twice");
  });

  it("gives no warning when settings.json cannot be opened", async () => {
    const system = {
      env: {},
      files: { read: () => Promise.reject(new Error("permission denied")) },
      home: "/home/ada",
    } as unknown as System;

    expect(await TARGETS.copilot.warning?.(system)).toBeUndefined();
  });

  it("gives no warning when settings.json cannot be read", async () => {
    const system = {
      ...fakeSystem(),
      files: fakeFiles({ [SETTINGS]: "{ //" }),
    };

    expect(await TARGETS.copilot.warning?.(system)).toBeUndefined();
  });

  it("gives no warning for other settings", async () => {
    expect(await warningWith({ model: "gpt-5.6-sol" })).toBeUndefined();
  });
});
