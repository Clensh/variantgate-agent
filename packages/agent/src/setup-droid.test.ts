import { describe, expect, it } from "vitest";
import { MISTAKE_EXIT } from "./command.js";
import { DROID_MATCHER } from "./hook-droid.js";
import {
  connectedFiles,
  jsonAt,
  localHook,
  NPX_SCRIPT,
  setupRun,
} from "./test-setup.js";
import { NPX_COMMAND } from "./version.js";

const DROID_PATH = "/home/ada/.factory/settings.json";
const HOOK = { command: localHook("droid"), timeout: 150, type: "command" };
const GROUP = { hooks: [HOOK], matcher: DROID_MATCHER };

/** Runs setup droid with Droid's settings holding `settings`. */
function setupWith(settings: unknown) {
  const text =
    typeof settings === "string" ? settings : JSON.stringify(settings);
  return setupRun(["droid"], connectedFiles({ [DROID_PATH]: text }));
}

/** A VariantGate group already in the settings, with `fields` changed. */
const ours = (fields: Record<string, unknown>, matcher = DROID_MATCHER) => ({
  hooks: { PreToolUse: [{ hooks: [{ ...HOOK, ...fields }], matcher }] },
});

describe("variantgate setup droid", () => {
  it("gates every tool but the look-only ones, with 150 seconds to answer", async () => {
    const { files } = await setupRun(["droid"]);

    expect(jsonAt(files, DROID_PATH)).toEqual({
      hooks: { PreToolUse: [GROUP] },
    });
  });

  it("runs the hook through npx when it is not installed", async () => {
    const { files } = await setupRun(["droid"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    const [hook] = jsonAt(files, DROID_PATH).hooks.PreToolUse[0].hooks;
    expect(hook.command).toBe(`${NPX_COMMAND} hook droid`);
  });

  it("keeps Droid's own settings, such as its models", async () => {
    const models = [{ model: "m", provider: "generic-chat-completion-api" }];

    const { files } = await setupWith({ customModels: models });

    expect(jsonAt(files, DROID_PATH).customModels).toEqual(models);
  });

  it("changes nothing when the hook is there already", async () => {
    const { code, files } = await setupWith(ours({}));

    expect(code).toBe(0);
    expect(jsonAt(files, DROID_PATH)).toEqual(ours({}));
  });

  it("says when a hook already there leaves out shell commands", async () => {
    const { err } = await setupWith(ours({}, "Create|Edit"));

    expect(err.join("\n")).toContain("leaves out shell commands");
  });

  it("says when a hook already there has too short a timeout", async () => {
    const { err } = await setupWith(ours({ timeout: 60 }));

    expect(err.join("\n")).toContain("Set its timeout to 150");
  });

  it("counts a timeout written as text as too short", async () => {
    const { err } = await setupWith(ours({ timeout: "150" }));

    expect(err.join("\n")).toContain("Set its timeout to 150");
  });

  it("counts a timeout that leaves no room for the longest wait as too short", async () => {
    const { err } = await setupWith(ours({ timeout: 140 }));

    expect(err.join("\n")).toContain("Set its timeout to 150");
  });

  it("counts a hook with no timeout as too short, since Droid then gives about a minute", async () => {
    const { err } = await setupWith(ours({ timeout: undefined }));

    expect(err.join("\n")).toContain("Set its timeout to 150");
  });

  it("does not count a hook without a type as present", async () => {
    const { files } = await setupWith(ours({ type: undefined }));

    expect(jsonAt(files, DROID_PATH).hooks.PreToolUse).toHaveLength(2);
  });

  it("adds its group beside an entry it cannot read", async () => {
    const { files } = await setupWith({ hooks: { PreToolUse: ["odd"] } });

    expect(jsonAt(files, DROID_PATH).hooks.PreToolUse).toEqual(["odd", GROUP]);
  });

  it("refuses settings with comments and prints the entry", async () => {
    const { code, out } = await setupWith('{ // mine\n "hooks": {} }');

    expect(code).toBe(MISTAKE_EXIT);
    expect(out.join("\n")).toContain("hook droid");
  });

  it("says a no blocks that call", async () => {
    const { err } = await setupRun(["droid"]);

    expect(err.join("\n")).toContain("a no blocks that call");
  });
});
