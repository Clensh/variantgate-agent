import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { pluginEntry } from "./setup-opencode.js";

type Before = (
  input: { sessionID?: string; tool: string },
  output: { args: unknown }
) => Promise<void>;

/** A hook command that saves what it got and prints `printed`, then exits with `code`. */
function hookThat(printed: string, code = 0, saveTo = "/dev/null") {
  const script = `let t="";process.stdin.on("data",d=>t+=d).on("end",()=>{require("fs").writeFileSync(${JSON.stringify(saveTo)},t);process.stdout.write(${JSON.stringify(printed)});process.exit(${code})})`;
  return `"${process.execPath}" -e '${script}'`;
}

/** The plugin `setup opencode` writes, loaded as OpenCode loads it. */
async function plugin(
  command: string,
  get: () => Promise<unknown> = () =>
    Promise.resolve({ data: { mcp: { shop: {} } } })
) {
  const folder = await mkdtemp(join(tmpdir(), "vg-opencode-"));
  const path = join(folder, "variantgate.js");
  const spec = { command, npx: false, timeout: 180, windows: false };
  await writeFile(path, pluginEntry(spec));
  const loaded = await import(pathToFileURL(path).href);
  const client = { config: { get } };
  const hooks = await loaded.VariantGate({ client, directory: "/repo" });
  return { before: hooks["tool.execute.before"] as Before, folder };
}

const ALLOW = JSON.stringify({ decision: "allow" });
const DENY = JSON.stringify({ decision: "deny", reason: "Not approved: no." });
const BASH = { tool: "bash" };
const ARGS = { args: { command: "rm -rf build" } };

describe("the OpenCode plugin", () => {
  it("lets a call the hook allowed go ahead", async () => {
    const { before } = await plugin(hookThat(ALLOW));

    await expect(before(BASH, ARGS)).resolves.toBeUndefined();
  });

  it("blocks a call the hook denied, with the reason", async () => {
    const { before } = await plugin(hookThat(DENY));

    await expect(before(BASH, ARGS)).rejects.toThrow(
      "VariantGate: Not approved: no."
    );
  });

  it.each([
    ["exits with an error", hookThat("", 3)],
    ["prints something else", hookThat("hello")],
    ["prints JSON with no decision", hookThat("[1]")],
    ["cannot start", "/nowhere/variantgate hook opencode"],
  ])("blocks the call when the hook %s", async (_, command) => {
    const { before } = await plugin(command);

    await expect(before(BASH, ARGS)).rejects.toThrow("VariantGate:");
  });

  it("freezes an approved call's arguments so no later plugin can change them", async () => {
    const { before } = await plugin(hookThat(ALLOW));
    const output = { args: { command: "npm test", env: { CI: "1" } } };

    await before(BASH, output);

    expect(() => {
      output.args.env.CI = "0";
    }).toThrow(TypeError);
  });

  it("blocks a call it cannot read", async () => {
    const { before } = await plugin(hookThat(ALLOW));

    await expect(before(BASH, undefined as never)).rejects.toThrow();
  });

  it("lets a tool that only looks go ahead without running the hook", async () => {
    const { before } = await plugin("/nowhere/variantgate hook opencode");

    await expect(before({ tool: "read" }, ARGS)).resolves.toBeUndefined();
  });

  it("sends the call, the folder and OpenCode's MCP servers", async () => {
    const saved = join(await mkdtemp(join(tmpdir(), "vg-sent-")), "call.json");
    const { before } = await plugin(hookThat(ALLOW, 0, saved));

    await before(BASH, ARGS);

    expect(JSON.parse(await readFile(saved, "utf8"))).toEqual({
      opencode: {
        ...ARGS,
        directory: "/repo",
        mcpServers: ["shop"],
        tool: "bash",
      },
    });
  });

  it("sends OpenCode's session id, which the hook names the run by", async () => {
    const saved = join(await mkdtemp(join(tmpdir(), "vg-sent-")), "call.json");
    const { before } = await plugin(hookThat(ALLOW, 0, saved));

    await before({ ...BASH, sessionID: "ses_1" }, ARGS);

    const sent = JSON.parse(await readFile(saved, "utf8"));
    expect(sent.opencode.sessionID).toBe("ses_1");
  });

  it("sends no server list when OpenCode's config cannot be read", async () => {
    const saved = join(await mkdtemp(join(tmpdir(), "vg-sent-")), "call.json");
    const failing = () => Promise.reject(new Error("down"));
    const { before } = await plugin(hookThat(ALLOW, 0, saved), failing);

    await before(BASH, ARGS);

    const sent = JSON.parse(await readFile(saved, "utf8"));
    expect(sent.opencode.mcpServers).toBeNull();
  });

  it("gives the hook the default wait for a wait that is not whole seconds", async () => {
    const saved = join(await mkdtemp(join(tmpdir(), "vg-wait-")), "wait.txt");
    const script = `require("fs").writeFileSync(${JSON.stringify(saved)},process.env.VARIANTGATE_OPENCODE_HOOK_WAIT);console.log(${JSON.stringify(ALLOW)})`;
    process.env.VARIANTGATE_OPENCODE_HOOK_WAIT = "90.5";
    const { before } = await plugin(`"${process.execPath}" -e '${script}'`);
    delete process.env.VARIANTGATE_OPENCODE_HOOK_WAIT;

    await before(BASH, ARGS);

    expect(await readFile(saved, "utf8")).toBe("300");
  });
});
