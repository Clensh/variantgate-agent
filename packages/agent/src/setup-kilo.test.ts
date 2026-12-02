import { describe, expect, it } from "vitest";
import { MISTAKE_EXIT } from "./command.js";
import {
  connectedFiles,
  localHook,
  NPX_SCRIPT,
  setupRun,
} from "./test-setup.js";
import { NPX_COMMAND } from "./version.js";

const PLUGIN_PATH = "/home/ada/.config/kilo/plugins/variantgate.js";
const SINGULAR_PATH = "/home/ada/.config/kilo/plugin/variantgate.js";
const OPENCODE_PATH = "/home/ada/.config/opencode/plugins/variantgate.js";

/** Runs setup kilo with Kilo's files already holding `stored`. */
function setupWith(stored: Record<string, string>) {
  return setupRun(["kilo"], connectedFiles(stored));
}

async function written() {
  const { files } = await setupRun(["kilo"]);
  return files.stored.get(PLUGIN_PATH) ?? "";
}

describe("variantgate setup kilo", () => {
  it("writes a plugin in Kilo's folder that runs the installed Kilo hook", async () => {
    const plugin = await written();

    expect(plugin).toContain(
      `const HOOK = ${JSON.stringify(localHook("kilo"))};`
    );
    expect(plugin).toContain('"tool.execute.before"');
  });

  it("leaves OpenCode's folder alone", async () => {
    const { files } = await setupRun(["kilo"]);

    expect(files.stored.has(OPENCODE_PATH)).toBe(false);
  });

  it("reads Kilo's own wait variable in the plugin", async () => {
    const plugin = await written();

    expect(plugin).toContain("process.env.VARIANTGATE_KILO_HOOK_WAIT");
    expect(plugin).not.toContain("VARIANTGATE_OPENCODE_HOOK_WAIT");
  });

  it("leaves Kilo's look-only names an MCP tool could share to the hook", async () => {
    expect(await written()).not.toContain('"board_read"');
  });

  it("gives npx more time to start the hook", async () => {
    const { files } = await setupRun(["kilo"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    expect(files.stored.get(PLUGIN_PATH)).toContain(`${NPX_COMMAND} hook kilo`);
  });

  it("puts the plugin under XDG_CONFIG_HOME when it is set", async () => {
    const { files } = await setupRun(["kilo"], connectedFiles(), {
      env: { XDG_CONFIG_HOME: "/work/config" },
    });

    expect(files.stored.has("/work/config/kilo/plugins/variantgate.js")).toBe(
      true
    );
  });

  it("changes nothing when the plugin is there already", async () => {
    const before = await written();

    const { code, files } = await setupWith({ [PLUGIN_PATH]: before });

    expect(code).toBe(0);
    expect(files.stored.get(PLUGIN_PATH)).toBe(before);
  });

  it("refuses to replace an OpenCode plugin copied into Kilo's folder", async () => {
    const { files: first } = await setupRun(["opencode"]);
    const copied = first.stored.get(OPENCODE_PATH) ?? "";

    const { code, files } = await setupWith({ [PLUGIN_PATH]: copied });

    expect(code).toBe(MISTAKE_EXIT);
    expect(files.stored.get(PLUGIN_PATH)).toBe(copied);
  });

  it("warns when Kilo's plugin folder's other name holds one too", async () => {
    const twin = 'const HOOK = "variantgate hook kilo";\n';

    const { err } = await setupWith({ [SINGULAR_PATH]: twin });

    expect(err.join("\n")).toContain(
      "Kilo also loads another VariantGate plugin"
    );
  });

  it("says to restart Kilo and that a no blocks only that call", async () => {
    const { err } = await setupRun(["kilo"]);

    expect(err.join("\n")).toContain("Restart Kilo");
    expect(err.join("\n")).toContain("a no blocks that call");
  });

  it("says that undoing it means deleting the file", async () => {
    const { err } = await setupRun(["kilo"]);

    expect(err).toContain(`To undo, delete ${PLUGIN_PATH}.`);
  });
});
