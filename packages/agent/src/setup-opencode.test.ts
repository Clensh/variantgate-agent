import { describe, expect, it } from "vitest";
import { MISTAKE_EXIT } from "./command.js";
import { pluginWarning } from "./setup-opencode.js";
import {
  connectedFiles,
  localHook,
  NPX_SCRIPT,
  setupRun,
} from "./test-setup.js";
import { fakeFiles, fakeSystem } from "./test-system.js";
import { NPX_COMMAND } from "./version.js";

const PLUGIN_PATH = "/home/ada/.config/opencode/plugins/variantgate.js";
const SINGULAR_PATH = "/home/ada/.config/opencode/plugin/variantgate.js";
const MARGIN_LINE = /^const MARGIN = (?<seconds>\d+);$/mu;
const ANY_HOOK_LINE = /^const HOOK = .*$/mu;

/** Runs setup opencode with OpenCode's files already holding `stored`. */
function setupWith(stored: Record<string, string>) {
  return setupRun(["opencode"], connectedFiles(stored));
}

describe("variantgate setup opencode", () => {
  it("writes a plugin that runs the installed hook", async () => {
    const { files } = await setupRun(["opencode"]);

    const plugin = files.stored.get(PLUGIN_PATH) ?? "";
    expect(plugin).toContain(
      `const HOOK = ${JSON.stringify(localHook("opencode"))};`
    );
    expect(plugin).toContain('"tool.execute.before"');
  });

  it("gives npx more time to start the hook", async () => {
    const { files } = await setupRun(["opencode"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    const plugin = files.stored.get(PLUGIN_PATH) ?? "";
    expect(plugin).toContain(`${NPX_COMMAND} hook opencode`);
    expect(plugin.match(MARGIN_LINE)?.groups?.seconds).toBe("300");
  });

  it("puts the plugin under XDG_CONFIG_HOME when it is set", async () => {
    const { files } = await setupRun(["opencode"], connectedFiles(), {
      env: { XDG_CONFIG_HOME: "/work/config" },
    });

    expect(
      files.stored.has("/work/config/opencode/plugins/variantgate.js")
    ).toBe(true);
  });

  it("changes nothing when the plugin is there already", async () => {
    const { files: first } = await setupRun(["opencode"]);
    const before = first.stored.get(PLUGIN_PATH) ?? "";

    const { code, files } = await setupWith({ [PLUGIN_PATH]: before });

    expect(code).toBe(0);
    expect(files.stored.get(PLUGIN_PATH)).toBe(before);
  });

  it("replaces a plugin an earlier version of setup wrote", async () => {
    const { files: first } = await setupRun(["opencode"]);
    const current = first.stored.get(PLUGIN_PATH) ?? "";
    const older = current.replace("PLUGIN_VERSION = 2;", "PLUGIN_VERSION = 1;");

    const { code, files } = await setupWith({ [PLUGIN_PATH]: older });

    expect(code).toBe(0);
    expect(files.stored.get(PLUGIN_PATH)).toBe(current);
  });

  it("replaces an earlier plugin saved with Windows line endings", async () => {
    const { files: first } = await setupRun(["opencode"]);
    const current = first.stored.get(PLUGIN_PATH) ?? "";
    const older = current.replace("PLUGIN_VERSION = 2;", "PLUGIN_VERSION = 1;");

    const { files } = await setupWith({
      [PLUGIN_PATH]: older.replaceAll("\n", "\r\n"),
    });

    expect(files.stored.get(PLUGIN_PATH)).toBe(current);
  });

  it("leaves a plugin of this version alone, even edited", async () => {
    const { files: first } = await setupRun(["opencode"]);
    const edited = (first.stored.get(PLUGIN_PATH) ?? "").replace(
      "const MARGIN = 60;",
      "const MARGIN = 90;"
    );

    const { files } = await setupWith({ [PLUGIN_PATH]: edited });

    expect(files.stored.get(PLUGIN_PATH)).toBe(edited);
  });

  it("replaces an unchanged plugin whose command is now the installed one", async () => {
    const { files: viaNpx } = await setupRun(["opencode"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    const { files } = await setupWith({
      [PLUGIN_PATH]: viaNpx.stored.get(PLUGIN_PATH) ?? "",
    });

    expect(files.stored.get(PLUGIN_PATH)).toContain(localHook("opencode"));
  });

  it.each([
    'const HOOK = process.env.HOOK ?? "variantgate hook opencode";',
    'const HOOK = "variantgate" + " hook opencode";',
  ])("leaves a plugin with its own HOOK line alone: %s", async (line) => {
    const { files: first } = await setupRun(["opencode"]);
    const current = first.stored.get(PLUGIN_PATH) ?? "";
    const edited = current.replace(ANY_HOOK_LINE, line);

    const { files } = await setupWith({ [PLUGIN_PATH]: edited });

    expect(files.stored.get(PLUGIN_PATH)).toBe(edited);
  });

  it("says to save the plugin as a file of its own, not inside theirs", async () => {
    const theirs = "export const Mine = async () => ({});\n";

    const { err } = await setupWith({ [PLUGIN_PATH]: theirs });

    expect(err.join("\n")).toContain("not inside that one");
  });

  it("refuses to replace someone else's plugin of that name", async () => {
    const theirs = "export const Mine = async () => ({});\n";

    const { code, files, err } = await setupWith({ [PLUGIN_PATH]: theirs });

    expect(code).toBe(MISTAKE_EXIT);
    expect(files.stored.get(PLUGIN_PATH)).toBe(theirs);
    expect(err.join("\n")).toContain("variantgate-approvals.js");
  });

  it("warns when the plugin folder's old name holds one too", async () => {
    const twin = 'const HOOK = "variantgate hook opencode";\n';

    const { err } = await setupWith({ [SINGULAR_PATH]: twin });

    expect(err.join("\n")).toContain("asked about twice");
  });

  it("says a no blocks only that call", async () => {
    const { err } = await setupRun(["opencode"]);

    expect(err.join("\n")).toContain("a no blocks that call");
  });

  it("prints the plugin and writes nothing with --print", async () => {
    const { files, out } = await setupRun(["opencode", "--print"]);

    expect(out.join("\n")).toContain("hook opencode");
    expect(files.stored.has(PLUGIN_PATH)).toBe(false);
  });

  it("says that undoing it means deleting the file", async () => {
    const { err } = await setupRun(["opencode"]);

    expect(err).toContain(`To undo, delete ${PLUGIN_PATH}.`);
  });

  it("gives no warning when the other folder cannot be read", async () => {
    const system = { ...fakeSystem(), files: fakeFiles({}, true) };

    expect(await pluginWarning(system)).toBeUndefined();
  });
});
