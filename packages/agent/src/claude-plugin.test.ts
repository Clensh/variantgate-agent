import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { HOOK_TIMEOUT_SECONDS } from "./setup-program.js";

const run = promisify(execFile);

/** Opens a shell parameter expansion. */
const EXPANSION = "${";

/** `variable` as the shell had it, else from the plugin's `option`. */
function passOn(variable: string, option: string): string {
  return `${variable}="${EXPANSION}${variable}:-$CLAUDE_PLUGIN_OPTION_${option}}"`;
}

/** What a hook would need to download something when it runs. */
const DOWNLOADS = /npx|https?:/u;

/** The runner bundled into the plugin (scripts/build-hook-runner.mjs). */
const RUNNER = `node "${EXPANSION}CLAUDE_PLUGIN_ROOT}/hooks/variantgate.mjs"`;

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

/** The plugin's PreToolUse hook group for `matcher`. */
async function hookGroup(matcher = "Bash") {
  const file = await pluginFile("hooks/hooks.json");
  const groups = (file.hooks as Record<string, unknown[]>).PreToolUse as {
    hooks: { command: string; timeout: number; type: string }[];
    matcher: string;
  }[];
  expect(groups.map((group) => group.matcher)).toEqual([
    "Bash",
    "Write|Edit|MultiEdit",
  ]);
  return groups.find((group) => group.matcher === matcher);
}

/** Whether the edit group starts the hook for `call`, which prints "asked". */
async function editAsks(call: Record<string, unknown>): Promise<boolean> {
  const group = await hookGroup("Write|Edit|MultiEdit");
  const command = group?.hooks[0]?.command.replace(
    `${RUNNER} hook claude-code`,
    "sh -c 'cat >/dev/null; printf asked'"
  );
  const child = run("bash", ["-c", command ?? ""]);
  child.child.stdin?.end(JSON.stringify(call));
  const { stdout } = await child;
  return stdout === "asked";
}

/** The key and address the hook command would hand the hook, in `env`. */
async function handedOver(env: Record<string, string>) {
  const group = await hookGroup();
  const command = group?.hooks[0]?.command.replace(
    `${RUNNER} hook claude-code`,
    'sh -c \'printf "%s|%s" "$VARIANTGATE_KEY" "$VARIANTGATE_API_URL"\''
  );
  const { stdout } = await run("bash", ["-c", command ?? ""], {
    env: { ...env, PATH: process.env.PATH },
  });
  return stdout;
}

describe("the Claude Code plugin", () => {
  it("runs the bundled hook before every shell command, and blocks the command when the hook cannot run", async () => {
    const group = await hookGroup();

    expect(group).toEqual({
      hooks: [
        {
          command: `${OPTIONS} ${RUNNER} hook claude-code`,
          onFailure: "block",
          shell: "bash",
          timeout: HOOK_TIMEOUT_SECONDS,
          type: "command",
        },
      ],
      matcher: "Bash",
    });
  });

  it("downloads nothing when a hook runs, so it runs only the code of the commit that was installed", async () => {
    const hooks = JSON.stringify(await pluginFile("hooks/hooks.json"));

    expect(hooks).not.toMatch(DOWNLOADS);
  });

  it("starts the hook before a Write or Edit that may touch Claude Code's settings, and skips other edits without starting node", async () => {
    const settings = { tool_input: { file_path: "/u/.claude/Settings.json" } };
    const plugins = { tool_input: { file_path: "/u/.claude/plugins/x.json" } };
    const source = { tool_input: { file_path: "src/app.ts" } };

    expect(await editAsks(settings)).toBe(true);
    expect(await editAsks(plugins)).toBe(true);
    expect(await editAsks(source)).toBe(false);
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
