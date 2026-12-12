import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MISTAKE_EXIT } from "./command.js";
import { crushCommand, crushEntry } from "./setup-crush.js";
import {
  connectedFiles,
  localHook,
  NPX_SCRIPT,
  setupRun,
} from "./test-setup.js";
import { NPX_COMMAND } from "./version.js";

const LOOK_FIRST = /^case "\$CRUSH_TOOL_NAME" in view\|ls\|/u;
const PLUGIN_PATH = "/home/ada/.config/crush/plugins/variantgate.sh";

/** Runs setup crush with the plugin file holding `text`. */
function setupWith(text: string) {
  return setupRun(["crush"], connectedFiles({ [PLUGIN_PATH]: text }));
}

describe("variantgate setup crush", () => {
  it("adds a PreToolUse hook with 150 seconds to answer", async () => {
    const { files } = await setupRun(["crush"]);

    const plugin = files.stored.get(PLUGIN_PATH) ?? "";
    expect(plugin).toContain("hook add PreToolUse");
    expect(plugin).toContain("--timeout 150");
  });

  it("runs the installed hook for every tool but the look-only ones", async () => {
    const { files } = await setupRun(["crush"]);

    expect(files.stored.get(PLUGIN_PATH)).toContain(
      `'${crushCommand(localHook("crush")).replaceAll("'", "'\\''")}'`
    );
  });

  it("runs the hook through npx when it is not installed", async () => {
    const { files } = await setupRun(["crush"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    expect(files.stored.get(PLUGIN_PATH)).toContain(
      `${NPX_COMMAND} hook crush`
    );
  });

  it("puts the plugin under CRUSH_GLOBAL_CONFIG when it is set", async () => {
    const { files } = await setupRun(["crush"], connectedFiles(), {
      env: { CRUSH_GLOBAL_CONFIG: "/work/crush" },
    });

    expect(files.stored.has("/work/crush/plugins/variantgate.sh")).toBe(true);
  });

  it("puts the plugin under XDG_CONFIG_HOME when it is set", async () => {
    const { files } = await setupRun(["crush"], connectedFiles(), {
      env: { XDG_CONFIG_HOME: "/work/config" },
    });

    expect(files.stored.has("/work/config/crush/plugins/variantgate.sh")).toBe(
      true
    );
  });

  it("changes nothing when its plugin is there already", async () => {
    const { files: first } = await setupRun(["crush"]);
    const text = first.stored.get(PLUGIN_PATH) ?? "";

    const { code, files } = await setupWith(text);

    expect(code).toBe(0);
    expect(files.stored.get(PLUGIN_PATH)).toBe(text);
  });

  it("leaves an edited VariantGate plugin as it is, and says so", async () => {
    const edited =
      "# VariantGate for Crush\nhook add PreToolUse --command 'variantgate hook crush'\n";

    const { err, files } = await setupWith(edited);

    expect(files.stored.get(PLUGIN_PATH)).toBe(edited);
    expect(err.join("\n")).toContain("differs from what setup writes");
  });

  it("refuses to overwrite a plugin VariantGate did not write", async () => {
    const { code, files } = await setupWith("provider add other\n");

    expect(code).toBe(MISTAKE_EXIT);
    expect(files.stored.get(PLUGIN_PATH)).toBe("provider add other\n");
  });

  it("says a subagent's own tool calls are not checked", async () => {
    const { err } = await setupRun(["crush"]);

    expect(err.join("\n")).toContain(
      "subagent's own tool calls are not checked"
    );
  });
});

describe("the command Crush runs", () => {
  it("lets look-only tools through before Node.js starts", () => {
    expect(crushCommand("x hook crush")).toMatch(LOOK_FIRST);
  });

  it("blocks the call with exit 2 when Node.js is missing", () => {
    expect(crushCommand("x hook crush")).toContain(
      "command -v node >/dev/null 2>&1 || {"
    );
    expect(crushCommand("x hook crush")).toContain("exit 2; }; x hook crush");
  });
});

describe("the plugin in Clensh/variantgate-crush", () => {
  it("runs the hook command setup writes, so Crush runs it once when both are there", () => {
    const repo = new URL(
      "../../../integrations/crush/variantgate.sh",
      import.meta.url
    );
    const spec = {
      command: `${NPX_COMMAND} hook crush`,
      npx: true,
      timeout: 150,
      windows: false,
    };
    const hook = (text: string) => text.slice(text.indexOf("hook add"));

    expect(hook(readFileSync(repo, "utf8"))).toBe(
      `${hook(crushEntry(spec))}\n`
    );
  });
});
