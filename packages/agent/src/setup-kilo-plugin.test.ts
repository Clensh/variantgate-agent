import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { kiloEntry } from "./setup-kilo.js";

type Before = (
  input: { tool: string },
  output: { args: unknown }
) => Promise<void>;

const ALLOW = JSON.stringify({ decision: "allow" });
const ARGS = { args: { command: "npm test" } };

/** The plugin `setup kilo` writes, loaded as Kilo loads it. */
async function plugin(command: string): Promise<Before> {
  const folder = await mkdtemp(join(tmpdir(), "vg-kilo-"));
  const path = join(folder, "variantgate.js");
  const spec = { command, npx: false, timeout: 180, windows: false };
  await writeFile(path, kiloEntry(spec));
  const loaded = await import(pathToFileURL(path).href);
  const client = { config: { get: () => Promise.resolve({ data: {} }) } };
  const hooks = await loaded.VariantGate({ client, directory: "/repo" });
  return hooks["tool.execute.before"] as Before;
}

describe("the Kilo plugin", () => {
  it("hands board_read to the hook, since an MCP tool could share its name", async () => {
    const before = await plugin("/nowhere/variantgate hook kilo");

    await expect(before({ tool: "board_read" }, ARGS)).rejects.toThrow(
      "VariantGate:"
    );
  });

  it("blocks a Kilo tool that does something when the hook cannot start", async () => {
    const before = await plugin("/nowhere/variantgate hook kilo");

    await expect(before({ tool: "background_process" }, ARGS)).rejects.toThrow(
      "VariantGate:"
    );
  });

  it("hands the hook Kilo's wait, not OpenCode's", async () => {
    const saved = join(await mkdtemp(join(tmpdir(), "vg-wait-")), "wait.txt");
    const script = `require("fs").writeFileSync(${JSON.stringify(saved)},String(process.env.VARIANTGATE_KILO_HOOK_WAIT));console.log(${JSON.stringify(ALLOW)})`;
    process.env.VARIANTGATE_KILO_HOOK_WAIT = "600";
    const before = await plugin(`"${process.execPath}" -e '${script}'`);
    delete process.env.VARIANTGATE_KILO_HOOK_WAIT;

    await before({ tool: "bash" }, ARGS);

    expect(await readFile(saved, "utf8")).toBe("600");
  });
});
