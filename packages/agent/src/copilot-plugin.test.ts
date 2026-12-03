import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { copilotEntry } from "./setup-copilot.js";
import { NPX_COMMAND } from "./version.js";

/** A file of the Copilot CLI plugin the public repository's root holds. */
async function pluginFile(path: string): Promise<unknown> {
  const url = new URL(
    `../../../integrations/agent-plugin/${path}`,
    import.meta.url
  );
  return JSON.parse(await readFile(url, "utf8"));
}

describe("the Copilot CLI plugin", () => {
  it("runs the hook exactly as variantgate setup copilot writes it through npx", async () => {
    const written = copilotEntry({
      command: `${NPX_COMMAND} hook copilot`,
      npx: true,
      timeout: 0,
      windows: false,
    });

    const hooks = await pluginFile("com.github.copilot/hooks/hooks.json");

    expect(hooks).toEqual(JSON.parse(written));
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
