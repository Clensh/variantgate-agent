import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { qwenEntry } from "./setup-qwen.js";

/** Opens a Qwen Code variable, which it fills in when it loads the manifest. */
const VARIABLE = "${";
const SEP = `${VARIABLE}/}`;

/** The runner bundled into the release archive (scripts/build-hook-runner.mjs). */
const RUNNER = `node "${VARIABLE}extensionPath}${SEP}hooks${SEP}variantgate.mjs" hook qwen-code`;

/** What a hook would need to download something when it runs. */
const DOWNLOADS = /npx|https?:/u;

/** A manifest the public repository's release archive holds. */
async function manifest(path: string): Promise<Record<string, unknown>> {
  const url = new URL(`../../../integrations/${path}`, import.meta.url);
  return JSON.parse(await readFile(url, "utf8"));
}

describe("the Qwen Code extension", () => {
  it("runs the bundled runner exactly as variantgate setup qwen-code would run a command", async () => {
    const written = qwenEntry({
      command: RUNNER,
      npx: false,
      timeout: 0,
      windows: false,
    });

    const qwen = await manifest("qwen-code/qwen-extension.json");

    expect({ hooks: qwen.hooks }).toEqual(JSON.parse(written));
    expect(JSON.stringify(qwen.hooks)).not.toMatch(DOWNLOADS);
  });

  it("offers the same MCP server, key setting and context as the Gemini CLI extension", async () => {
    const gemini = await manifest("gemini-cli/gemini-extension.json");

    const qwen = await manifest("qwen-code/qwen-extension.json");

    expect(qwen).toMatchObject({
      contextFileName: gemini.contextFileName,
      mcpServers: gemini.mcpServers,
      name: gemini.name,
      settings: gemini.settings,
    });
  });
});
