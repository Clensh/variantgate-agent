import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { qwenEntry } from "./setup-qwen.js";
import { NPX_COMMAND } from "./version.js";

/** A manifest the public repository's release archive holds. */
async function manifest(path: string): Promise<Record<string, unknown>> {
  const url = new URL(`../../../integrations/${path}`, import.meta.url);
  return JSON.parse(await readFile(url, "utf8"));
}

describe("the Qwen Code extension", () => {
  it("runs the hook exactly as variantgate setup qwen-code writes it through npx", async () => {
    const written = qwenEntry({
      command: `${NPX_COMMAND} hook qwen-code`,
      npx: true,
      timeout: 0,
      windows: false,
    });

    const qwen = await manifest("qwen-code/qwen-extension.json");

    expect({ hooks: qwen.hooks }).toEqual(JSON.parse(written));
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
