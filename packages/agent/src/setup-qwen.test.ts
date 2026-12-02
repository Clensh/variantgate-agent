import { describe, expect, it } from "vitest";
import { MISTAKE_EXIT } from "./command.js";
import { QWEN_MATCHER } from "./hook-qwen.js";
import { qwenPath } from "./setup-qwen.js";
import {
  connectedFiles,
  jsonAt,
  localHook,
  NPX_SCRIPT,
  setupRun,
} from "./test-setup.js";
import { fakeSystem } from "./test-system.js";
import { NPX_COMMAND } from "./version.js";

const QWEN_PATH = "/home/ada/.qwen/settings.json";
const HOOK = {
  command: localHook("qwen-code"),
  env: { VARIANTGATE_QWEN_HOOK_WAIT: "30" },
  name: "variantgate",
  timeout: 60,
  type: "command",
};
const GROUP = { hooks: [HOOK], matcher: QWEN_MATCHER };

/** Runs setup qwen-code with Qwen Code's settings holding `settings`. */
function setupWith(settings: unknown) {
  const text =
    typeof settings === "string" ? settings : JSON.stringify(settings);
  return setupRun(["qwen-code"], connectedFiles({ [QWEN_PATH]: text }));
}

describe("variantgate setup qwen-code", () => {
  it("gates every tool but the look-only ones, with time to wait for a person", async () => {
    const { files } = await setupRun(["qwen-code"]);

    expect(jsonAt(files, QWEN_PATH)).toEqual({
      hooks: { PreToolUse: [GROUP] },
    });
  });

  it("waits less when npx has to start the hook first", async () => {
    const { files } = await setupRun(["qwen-code"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    const [hook] = jsonAt(files, QWEN_PATH).hooks.PreToolUse[0].hooks;
    expect(hook).toMatchObject({
      command: `${NPX_COMMAND} hook qwen-code`,
      env: { VARIANTGATE_QWEN_HOOK_WAIT: "25" },
    });
  });

  it("keeps the settings and hooks already there", async () => {
    const mine = { hooks: [{ command: "./audit.sh", type: "command" }] };
    const before = { hooks: { PreToolUse: [mine] }, model: { name: "qwen3" } };

    const { files } = await setupWith(before);

    expect(jsonAt(files, QWEN_PATH)).toEqual({
      hooks: { PreToolUse: [mine, GROUP] },
      model: { name: "qwen3" },
    });
  });

  it("keeps a group it cannot read and adds its own beside it", async () => {
    const odd = { matcher: "Bash" };

    const { files } = await setupWith({ hooks: { PreToolUse: [odd] } });

    expect(jsonAt(files, QWEN_PATH).hooks.PreToolUse).toEqual([odd, GROUP]);
  });

  it("adds its own group beside a hook without a type, which Qwen Code skips", async () => {
    const untyped = { hooks: [{ command: localHook("qwen-code") }] };

    const { files } = await setupWith({ hooks: { PreToolUse: [untyped] } });

    expect(jsonAt(files, QWEN_PATH).hooks.PreToolUse).toEqual([untyped, GROUP]);
  });

  it("says when its matcher leaves out web fetches", async () => {
    const matcher =
      "^(run_shell_command|write_file|edit|notebook_edit|mcp__.*)$";
    const group = { hooks: [HOOK], matcher };

    const { err } = await setupWith({ hooks: { PreToolUse: [group] } });

    expect(err.join("\n")).toContain("leaves out");
  });

  it("adds nothing when the hook is there already", async () => {
    const before = JSON.stringify({ hooks: { PreToolUse: [GROUP] } });

    const { err, files } = await setupWith(before);

    expect(files.stored.get(QWEN_PATH)).toBe(before);
    expect(err.join("\n")).toContain("Nothing to change");
  });

  it("leaves alone settings with comments, printing the group", async () => {
    const before = '// mine\n{"hooks":{}}';

    const { code, files, out } = await setupWith(before);

    expect(code).toBe(MISTAKE_EXIT);
    expect(files.stored.get(QWEN_PATH)).toBe(before);
    expect(JSON.parse(out.join("\n")).hooks.PreToolUse[0]).toEqual(GROUP);
  });

  it("warns that disableAllHooks turns the new hook off", async () => {
    const { err, files } = await setupWith({ disableAllHooks: true });

    expect(jsonAt(files, QWEN_PATH).hooks.PreToolUse).toEqual([GROUP]);
    expect(err.join("\n")).toContain("runs no hook");
  });

  it("says a call is not stopped when npx cannot start the hook", async () => {
    const { err } = await setupRun(["qwen-code"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    expect(err.join("\n")).toContain("the call is not stopped");
  });
});

describe("notes on a VariantGate hook already in Qwen Code's settings", () => {
  const noteFor = async (group: Record<string, unknown>, hook = {}) => {
    const changed = { ...GROUP, ...group, hooks: [{ ...HOOK, ...hook }] };
    const { err } = await setupWith({ hooks: { PreToolUse: [changed] } });
    return err.join("\n");
  };

  it("says when its matcher leaves out MCP tools", async () => {
    const note = await noteFor({
      matcher: "^(run_shell_command|write_file|edit)$",
    });

    expect(note).toContain("leaves out");
  });

  it("counts Claude Code's names, which Qwen Code also reads", async () => {
    const matcher = "Bash|Write|Edit|NotebookEdit|WebFetch|mcp__.*";

    expect(await noteFor({ matcher })).not.toContain("leaves out");
  });

  it("says when it may wait past its timeout, which lets the call run", async () => {
    expect(await noteFor({}, { timeout: 30 })).toContain("runs out of time");
  });

  it("reads a timeout of 1000 or more as milliseconds, as Qwen Code does", async () => {
    expect(await noteFor({}, { timeout: 30_000 })).toContain(
      "runs out of time"
    );
  });

  it("says nothing of a long wait, which the hook cuts to fit the 60 seconds", async () => {
    const hook = { env: { VARIANTGATE_QWEN_HOOK_WAIT: "120" }, timeout: 150 };

    expect(await noteFor({}, hook)).not.toContain("runs out of time");
  });

  it("says nothing about the group setup writes", async () => {
    const note = await noteFor({});

    expect(note).not.toContain("leaves out");
    expect(note).not.toContain("runs out of time");
  });
});

describe("where Qwen Code keeps its settings", () => {
  const pathWith = (QWEN_HOME?: string) =>
    qwenPath({ ...fakeSystem(), env: { QWEN_HOME } });

  it("uses ~/.qwen by default", () => {
    expect(pathWith()).toBe(QWEN_PATH);
  });

  it("uses QWEN_HOME when it is set", () => {
    expect(pathWith("/work/qwen")).toBe("/work/qwen/settings.json");
  });

  it("reads a leading ~ in QWEN_HOME as the home folder", () => {
    expect(pathWith("~/q")).toBe("/home/ada/q/settings.json");
  });

  it("treats an empty QWEN_HOME as unset", () => {
    expect(pathWith("")).toBe(QWEN_PATH);
  });
});
