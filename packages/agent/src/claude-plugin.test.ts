import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { HOOK_TIMEOUT_SECONDS } from "./setup-program.js";
import { NPX_COMMAND } from "./version.js";

const run = promisify(execFile);

/** Opens a shell parameter expansion. */
const EXPANSION = "${";

/** `variable` as the shell had it, else from the plugin's `option`. */
function passOn(variable: string, option: string): string {
  return `${variable}="${EXPANSION}${variable}:-$CLAUDE_PLUGIN_OPTION_${option}}"`;
}

/** The shell's key and address, or the plugin's options, before the hook runs. */
const OPTIONS = `${passOn("VARIANTGATE_KEY", "AGENT_KEY")} ${passOn("VARIANTGATE_API_URL", "API_URL")}`;

/** A file of the Claude Code plugin, from the repository's root. */
async function pluginFile(path: string): Promise<Record<string, unknown>> {
  const url = new URL(
    `../../../integrations/claude-code/${path}`,
    import.meta.url
  );
  return JSON.parse(await readFile(url, "utf8"));
}

/** The plugin's one PreToolUse hook group. */
async function hookGroup() {
  const file = await pluginFile("hooks/hooks.json");
  const groups = (file.hooks as Record<string, unknown[]>).PreToolUse as {
    hooks: { command: string; timeout: number; type: string }[];
    matcher: string;
  }[];
  expect(groups).toHaveLength(1);
  return groups[0];
}

/** The key and address the hook command would hand the hook, in `env`. */
async function handedOver(env: Record<string, string>) {
  const group = await hookGroup();
  const command = group?.hooks[0]?.command.replace(
    `${NPX_COMMAND} hook claude-code`,
    'sh -c \'printf "%s|%s" "$VARIANTGATE_KEY" "$VARIANTGATE_API_URL"\''
  );
  const { stdout } = await run("bash", ["-c", command ?? ""], {
    env: { ...env, PATH: process.env.PATH },
  });
  return stdout;
}

describe("the Claude Code plugin", () => {
  it("runs the hook variantgate setup claude-code writes through npx before every shell command, and blocks it when the hook cannot run", async () => {
    const group = await hookGroup();

    expect(group).toEqual({
      hooks: [
        {
          command: `${OPTIONS} ${NPX_COMMAND} hook claude-code`,
          onFailure: "block",
          shell: "bash",
          timeout: HOOK_TIMEOUT_SECONDS,
          type: "command",
        },
      ],
      matcher: "Bash",
    });
  });

  it("hands the hook the key and address saved in the plugin's options", async () => {
    const env = {
      CLAUDE_PLUGIN_OPTION_AGENT_KEY: "gl_plugin",
      CLAUDE_PLUGIN_OPTION_API_URL: "https://approvals.example",
    };

    expect(await handedOver(env)).toBe("gl_plugin|https://approvals.example");
  });

  it("keeps a key and address the shell already set, so a key never goes to an API it was not made for", async () => {
    const env = {
      CLAUDE_PLUGIN_OPTION_AGENT_KEY: "gl_plugin",
      CLAUDE_PLUGIN_OPTION_API_URL: "https://api.variantgate.com",
      VARIANTGATE_API_URL: "https://approvals.corp",
      VARIANTGATE_KEY: "gl_corp",
    };

    expect(await handedOver(env)).toBe("gl_corp|https://approvals.corp");
  });

  it("leaves the key empty when the plugin has none, so the saved login is used", async () => {
    const env = { CLAUDE_PLUGIN_OPTION_AGENT_KEY: "" };

    expect(await handedOver(env)).toBe("|");
  });

  it("defaults to the hosted API and asks for a key only as a secret", async () => {
    const manifest = await pluginFile(".claude-plugin/plugin.json");

    expect(manifest.userConfig).toMatchObject({
      agent_key: { sensitive: true },
      api_url: { default: "https://api.variantgate.com" },
    });
  });
});
