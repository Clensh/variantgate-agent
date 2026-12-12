import { readFileSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { piEntry, piPackageEntry } from "./setup-pi.js";
import {
  connectedFiles,
  localHook,
  NPX_SCRIPT,
  recorder,
  setupRun,
} from "./test-setup.js";
import { NPX_COMMAND, VERSION } from "./version.js";

const EXTENSION_PATH = "/home/ada/.pi/agent/extensions/variantgate.js";

interface Event {
  input: Record<string, unknown>;
  toolName: string;
}
type Handler = (
  event: Event,
  ctx: unknown
) => Promise<{ block?: boolean; reason?: string } | undefined>;

const CTX = {
  cwd: "/repo",
  sessionManager: { getSessionId: () => "019b-pi" },
};

/** The extension `setup pi` writes, loaded as Pi loads it: its handler. */
async function handler(command: string): Promise<Handler> {
  const folder = await mkdtemp(join(tmpdir(), "vg-pi-"));
  const path = join(folder, "variantgate.mjs");
  const spec = { command, npx: false, timeout: 180, windows: false };
  await writeFile(path, piEntry(spec));
  const loaded = await import(pathToFileURL(path).href);
  let found: Handler | undefined;
  const on = (event: string, h: Handler) => {
    found = event === "tool_call" ? h : found;
  };
  loaded.default({ on });
  return found as Handler;
}

const shell = () => ({ input: { command: "npm test" }, toolName: "bash" });

describe("variantgate setup pi", () => {
  it("writes an extension in Pi's extensions folder that runs the installed Pi hook", async () => {
    const { files } = await setupRun(["pi"]);

    expect(files.stored.get(EXTENSION_PATH)).toContain(
      `const HOOK = ${JSON.stringify(localHook("pi"))};`
    );
  });

  it("gives npx more time to start the hook", async () => {
    const { files } = await setupRun(["pi"], connectedFiles(), {
      script: NPX_SCRIPT,
    });

    expect(files.stored.get(EXTENSION_PATH)).toContain(
      `${NPX_COMMAND} hook pi`
    );
  });

  it("puts the extension under PI_CODING_AGENT_DIR when it is set", async () => {
    const { files } = await setupRun(["pi"], connectedFiles(), {
      env: { PI_CODING_AGENT_DIR: "/work/pi" },
    });

    expect(files.stored.has("/work/pi/extensions/variantgate.js")).toBe(true);
  });

  it("says to reload Pi and that a no blocks only that call", async () => {
    const { err } = await setupRun(["pi"]);

    expect(err.join("\n")).toContain("/reload");
    expect(err.join("\n")).toContain("a no blocks that call");
  });

  it("leaves another extension called variantgate.js alone", async () => {
    const other = { [EXTENSION_PATH]: "export default function () {}\n" };

    const { err, files } = await setupRun(["pi"], connectedFiles(other));

    expect(files.stored.get(EXTENSION_PATH)).toBe(other[EXTENSION_PATH]);
    expect(err.join("\n")).toContain("variantgate-approvals.js");
  });
});

describe("the Pi extension", () => {
  it("blocks the call with a reason when the hook cannot start", async () => {
    const onCall = await handler("/nowhere/variantgate hook pi");

    const result = await onCall(shell(), CTX);

    expect(result?.block).toBe(true);
    expect(result?.reason).toContain("VariantGate:");
  });

  it("lets the call run only when the hook says yes", async () => {
    const [command] = await recorder({ decision: "allow" });
    const onCall = await handler(command);

    const result = await onCall(shell(), CTX);

    expect(result).toBeUndefined();
  });

  it("tells the model the person's reason for a no", async () => {
    const [command] = await recorder({ decision: "deny", reason: "Not now." });
    const onCall = await handler(command);

    const result = await onCall(shell(), CTX);

    expect(result).toEqual({ block: true, reason: "VariantGate: Not now." });
  });

  it("sends the hook the call in Claude Code's shape with Pi's folder and session", async () => {
    const [command, saved] = await recorder({ decision: "allow" });
    const onCall = await handler(command);

    await onCall(shell(), CTX);

    expect(JSON.parse(await readFile(saved, "utf8"))).toEqual({
      cwd: "/repo",
      hook_event_name: "PreToolUse",
      session_id: "019b-pi",
      tool_input: { command: "npm test" },
      tool_name: "bash",
    });
  });

  it("freezes an approved call so a later extension cannot change what runs", async () => {
    const [command] = await recorder({ decision: "allow" });
    const onCall = await handler(command);
    const event = shell();

    await onCall(event, CTX);

    expect(Object.isFrozen(event.input)).toBe(true);
  });

  it.each(["read", "grep", "find", "ls", "tool_search"])(
    "lets %s go ahead without starting the hook",
    async (toolName) => {
      const onCall = await handler("/nowhere/variantgate hook pi");

      const result = await onCall({ input: {}, toolName }, CTX);

      expect(result).toBeUndefined();
    }
  );
});

describe("the Pi package in Clensh/variantgate-pi", () => {
  const read = (path: string) =>
    readFileSync(
      new URL(`../../../integrations/pi/${path}`, import.meta.url),
      "utf8"
    );

  it("ships the extension setup writes, running the runner bundled beside it", () => {
    expect(read("extensions/variantgate.js")).toBe(`${piPackageEntry()}\n`);
  });

  it("names the version of the runner it bundles", () => {
    expect(JSON.parse(read("package.json")).version).toBe(VERSION);
  });
});
