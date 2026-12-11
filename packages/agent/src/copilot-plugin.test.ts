import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { copilotEntry } from "./setup-copilot.js";

const run = promisify(execFile);

/** What a hook would need to download something when it runs. */
const DOWNLOADS = /npx|https?:/u;

/** The runner bundled into the plugin's root (scripts/build-hook-runner.mjs). */
const BASH = 'node "$COPILOT_PLUGIN_ROOT/hooks/variantgate.mjs" hook copilot';
const POWERSHELL =
  "node (Join-Path $env:COPILOT_PLUGIN_ROOT 'hooks/variantgate.mjs') hook copilot";

/** A file of the Copilot CLI plugin the public repository's root holds. */
async function pluginFile(path: string): Promise<Record<string, unknown>> {
  const url = new URL(
    `../../../integrations/agent-plugin/${path}`,
    import.meta.url
  );
  return JSON.parse(await readFile(url, "utf8"));
}

describe("the Copilot CLI plugin", () => {
  it("runs the bundled hook with the wait and matcher variantgate setup copilot writes", async () => {
    const {
      hooks: {
        preToolUse: [{ command: _, ...settings }],
      },
    } = JSON.parse(
      copilotEntry({ command: "x", npx: false, timeout: 0, windows: false })
    );

    const hooks = await pluginFile("com.github.copilot/hooks/hooks.json");

    expect(hooks).toEqual({
      hooks: {
        preToolUse: [{ ...settings, bash: BASH, powershell: POWERSHELL }],
      },
      version: 1,
    });
  });

  it("downloads nothing when its hook runs", async () => {
    const hooks = await pluginFile("com.github.copilot/hooks/hooks.json");

    expect(JSON.stringify(hooks)).not.toMatch(DOWNLOADS);
  });

  it("starts the runner from the plugin's own folder, wherever Copilot runs it", async () => {
    const root = await mkdtemp(join(tmpdir(), "vg-copilot-"));
    await mkdir(join(root, "hooks"));
    const echo = "console.log(process.argv.slice(2).join(' '))";
    await writeFile(join(root, "hooks/variantgate.mjs"), echo);

    const { stdout } = await run("bash", ["-c", BASH], {
      cwd: tmpdir(),
      env: { COPILOT_PLUGIN_ROOT: root, PATH: process.env.PATH },
    });

    expect(stdout.trim()).toBe("hook copilot");
  });

  it("declares Agent Plugins 1.0, so Copilot finds its hooks under com.github.copilot", async () => {
    const manifest = await pluginFile("plugin.json");

    expect(manifest).toMatchObject({
      $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
      name: "variantgate",
    });
  });

  it("is the one plugin of the repository's Copilot marketplace, at its root", async () => {
    const marketplace = await pluginFile(".github/plugin/marketplace.json");

    expect(marketplace).toMatchObject({
      name: "variantgate",
      plugins: [{ name: "variantgate", source: "./" }],
    });
  });
});
