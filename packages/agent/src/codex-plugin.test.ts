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

describe("the Codex plugin", () => {
  it("runs the hook exactly as variantgate setup codex writes it through npx", async () => {
    const written = tomlValues(
      tomlEntry({
        command: `${NPX_COMMAND} hook codex`,
        npx: true,
        timeout: HOOK_TIMEOUT_SECONDS,
        windows: false,
      })
    );

    const file = await repoFile("integrations/codex/hooks/hooks.json");
    const groups = (file.hooks as Record<string, unknown[]>).PreToolUse as {
      hooks: Record<string, unknown>[];
      matcher: string;
    }[];

    expect(groups).toHaveLength(1);
    expect({
      ...groups[0]?.hooks[0],
      matcher: groups[0]?.matcher,
    }).toMatchObject(written);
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
