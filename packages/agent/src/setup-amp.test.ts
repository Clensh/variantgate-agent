import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { ampEntry } from "./setup-amp.js";
import {
  connectedFiles,
  localHook,
  NPX_SCRIPT,
  setupRun,
} from "./test-setup.js";
import { NPX_COMMAND } from "./version.js";

const PLUGIN_PATH = "/home/ada/.config/amp/plugins/variantgate.ts";

type Handler = (event: unknown) => Promise<Record<string, unknown>>;

const HELPERS = {
  filePathFromURI: (uri: { path: string }) => uri.path,
  filesModifiedByToolCall: () => [{ path: "/repo/AGENTS.md" }],
  shellCommandFromToolCall: () => ({ command: "npm test", dir: "/repo" }),
};
const CALL = { input: { command: "npm test" }, thread: { id: "T-1" } };

/** The plugin `setup amp` writes, loaded as Amp loads it: its handler. */
async function handler(command: string): Promise<Handler> {
  const folder = await mkdtemp(join(tmpdir(), "vg-amp-"));
  const path = join(folder, "variantgate.mjs");
  const spec = { command, npx: false, timeout: 180, windows: false };
  await writeFile(path, ampEntry(spec));
  const loaded = await import(pathToFileURL(path).href);
  let found: Handler | undefined;
  const on = (event: string, h: Handler) => {
    found = event === "tool.call" ? h : found;
  };
  loaded.default({ helpers: HELPERS, on });
  return found as Handler;
}

/** A hook command that saves what it was sent and prints `answer`. */
async function recorder(answer: unknown): Promise<[string, string]> {
  const saved = join(await mkdtemp(join(tmpdir(), "vg-in-")), "in.json");
  const script = `let t="";process.stdin.on("data",d=>t+=d).on("end",()=>{require("fs").writeFileSync(${JSON.stringify(saved)},t);console.log(${JSON.stringify(JSON.stringify(answer))})})`;
  return [`"${process.execPath}" -e '${script}'`, saved];
}

describe("variantgate setup amp", () => {
  it("writes a plugin in Amp's plugin folder that runs the installed Amp hook", async () => {
    const { files } = await setupRun(["amp"]);

    expect(files.stored.get(PLUGIN_PATH)).toContain(
      `const HOOK = ${JSON.stringify(localHook("amp"))};`
    );
  });

  it("gives npx more time to start the hook", async () => {
    const { files } = await setupRun(["amp"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    expect(files.stored.get(PLUGIN_PATH)).toContain(`${NPX_COMMAND} hook amp`);
  });

  it("puts the plugin under XDG_CONFIG_HOME when it is set", async () => {
    const { files } = await setupRun(["amp"], connectedFiles(), {
      env: { XDG_CONFIG_HOME: "/work/config" },
    });

    expect(files.stored.has("/work/config/amp/plugins/variantgate.ts")).toBe(
      true
    );
  });

  it("says to reload Amp's plugins and that a no blocks only that call", async () => {
    const { err } = await setupRun(["amp"]);

    expect(err.join("\n")).toContain("plugins: reload");
    expect(err.join("\n")).toContain("a no blocks that call");
  });

  it("suggests a TypeScript name beside another plugin called variantgate.ts", async () => {
    const other = { [PLUGIN_PATH]: "export default function () {}\n" };

    const { err } = await setupRun(["amp"], connectedFiles(other));

    expect(err.join("\n")).toContain("variantgate-approvals.ts");
  });
});

describe("the Amp plugin", () => {
  it("rejects the call and goes on when the hook cannot start", async () => {
    const onCall = await handler("/nowhere/variantgate hook amp");

    const result = await onCall({ ...CALL, tool: "shell_command" });

    expect(result.action).toBe("reject-and-continue");
    expect(result.message).toContain("VariantGate:");
  });

  it("allows the call only when the hook says yes", async () => {
    const [command] = await recorder({ decision: "allow" });
    const onCall = await handler(command);

    const result = await onCall({ ...CALL, tool: "shell_command" });

    expect(result).toEqual({ action: "allow" });
  });

  it("tells the model the person's reason for a no", async () => {
    const [command] = await recorder({ decision: "deny", reason: "Not now." });
    const onCall = await handler(command);

    const result = await onCall({ ...CALL, tool: "edit_file" });

    expect(result).toEqual({
      action: "reject-and-continue",
      message: "VariantGate: Not now.",
    });
  });

  it("sends the hook the command and files Amp's helpers read", async () => {
    const [command, saved] = await recorder({ decision: "allow" });
    const onCall = await handler(command);

    await onCall({ ...CALL, tool: "shell_command" });

    expect(JSON.parse(await readFile(saved, "utf8"))).toMatchObject({
      amp: {
        files: ["/repo/AGENTS.md"],
        shell: { dir: "/repo" },
        thread: "T-1",
      },
    });
  });

  it.each(["Read", "get_diagnostics"])(
    "lets %s go ahead without starting the hook",
    async (tool) => {
      const onCall = await handler("/nowhere/variantgate hook amp");

      const result = await onCall({ ...CALL, tool });

      expect(result).toEqual({ action: "allow" });
    }
  );
});
