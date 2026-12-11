import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { HOOK_TIMEOUT_SECONDS } from "./setup-program.js";
import { tomlEntry } from "./setup-toml.js";
import { NPX_COMMAND } from "./version.js";

/** A file of the Codex plugin, from the repository's root. */
async function repoFile(path: string): Promise<Record<string, unknown>> {
  const url = new URL(`../../../${path}`, import.meta.url);
  return JSON.parse(await readFile(url, "utf8"));
}

/** The values of `key = value` lines in a TOML hook entry. */
function tomlValues(text: string): Record<string, unknown> {
  const lines = text.split("\n").filter((line) => line.includes(" = "));
  return Object.fromEntries(
    lines.map((line) => {
      const [key = "", value = "null"] = line.split(" = ");
      return [key, JSON.parse(value)];
    })
  );
}

/** The bundled runner (scripts/build-hook-runner.mjs), from the plugin's folder. */
const RUNNER = 'node "$PLUGIN_ROOT/hooks/variantgate.mjs" hook codex';

/** What a hook would need to download something when it runs. */
const DOWNLOADS = /npx|https?:/u;

/** The plugin's one PreToolUse hook entry, with its group's matcher. */
async function pluginHooks(): Promise<Record<string, unknown>[]> {
  const file = await repoFile("integrations/codex/hooks/hooks.json");
  const groups = (file.hooks as Record<string, unknown[]>).PreToolUse as {
    hooks: Record<string, unknown>[];
    matcher: string;
  }[];
  return groups.flatMap(({ hooks, matcher }) =>
    hooks.map((hook) => ({ ...hook, matcher }))
  );
}

describe("the Codex plugin", () => {
  it("runs the bundled runner exactly as variantgate setup codex writes a hook", async () => {
    const written = tomlValues(
      tomlEntry({
        command: RUNNER,
        npx: false,
        timeout: HOOK_TIMEOUT_SECONDS,
        windows: false,
      })
    );

    const [entry] = await pluginHooks();

    expect(entry).toMatchObject(written);
    expect(entry?.command).not.toMatch(DOWNLOADS);
  });

  it("adds one hook, so each command is asked about once", async () => {
    expect(await pluginHooks()).toHaveLength(1);
  });

  it("blocks the command when its hook cannot start", async () => {
    const [entry] = await pluginHooks();

    expect(entry?.onFailure).toBe("block");
  });

  it("starts the hook through the pinned npx package on Windows", async () => {
    const [entry] = await pluginHooks();

    expect(entry?.commandWindows).toBe(`${NPX_COMMAND} hook codex`);
  });

  it("names its hooks and skills in the manifest Codex reads", async () => {
    const manifest = await repoFile(
      "integrations/codex/.codex-plugin/plugin.json"
    );

    expect(manifest).toMatchObject({
      hooks: "./hooks/hooks.json",
      name: "variantgate",
      skills: "./skills/",
    });
  });

  it("is the one plugin of the repository's Codex marketplace", async () => {
    const marketplace = await repoFile(
      "integrations/public-repo/codex-marketplace.json"
    );

    expect(marketplace).toMatchObject({
      name: "variantgate",
      plugins: [
        { name: "variantgate", source: { path: "./integrations/codex" } },
      ],
    });
  });
});
