/** Running `variantgate setup` on a fake computer that is already connected. */

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "./cli.js";
import type { Env } from "./command.js";
import { CONNECTED, type Reply } from "./test-login.js";
import {
  type FakeFiles,
  fakeComputer,
  fakeFiles,
  SAVED_PATH,
} from "./test-system.js";

export const CLAUDE_PATH = "/home/ada/.claude/settings.json";
export const CODEX_PATH = "/home/ada/.codex/config.toml";
export const GEMINI_PATH = "/home/ada/.gemini/settings.json";
export const CURSOR_PATH = "/home/ada/.cursor/hooks.json";
export const COPILOT_PATH = "/home/ada/.copilot/hooks/variantgate.json";
export const NPX_SCRIPT =
  "/home/ada/.npm/_npx/4f2a/node_modules/.bin/variantgate";

/** A saved key for the hosted API, as `variantgate login` leaves it. */
export const SAVED_KEY = JSON.stringify({
  api_url: "https://api.variantgate.com",
  key: "gl_saved",
  key_id: "k0",
});

/** What this package's installed `variantgate` file says. */
export const BIN = '#!/usr/bin/env node\nimport { main } from "./cli.js";';

/** Where the installed command is on the fake computer. */
export const INSTALLED = "/usr/local/bin/variantgate";

/** The hook command for `tool` with the installed command. */
export const localHook = (tool: string) => `'${INSTALLED}' hook ${tool}`;

/** The fake computer's files: the installed command, plus `stored`. */
export function bareFiles(stored: Record<string, string> = {}) {
  return fakeFiles({ [INSTALLED]: BIN, ...stored });
}

/** The fake computer's files: the command, a saved key, plus `stored`. */
export function connectedFiles(stored: Record<string, string> = {}) {
  return bareFiles({ [SAVED_PATH]: SAVED_KEY, ...stored });
}

/** Runs `variantgate setup ARGS` and says what it printed and left behind. */
export async function setupRun(
  args: string[],
  files: FakeFiles = connectedFiles(),
  options: {
    env?: Env;
    platform?: string;
    replies?: Reply[];
    script?: string;
  } = {}
) {
  const computer = fakeComputer(
    { PATH: "/usr/bin:/usr/local/bin", ...options.env },
    files,
    options.replies ?? CONNECTED
  );
  computer.io.script = options.script ?? INSTALLED;
  computer.io.platform = options.platform ?? computer.io.platform;
  const code = await main(["setup", ...args], computer.io);
  return { ...computer, code, files };
}

/** The JSON file at `path`, parsed. */
export function jsonAt(files: FakeFiles, path: string) {
  return JSON.parse(files.stored.get(path) ?? "null");
}

/** A hook command that saves what it was sent and prints `answer`. */
export async function recorder(answer: unknown): Promise<[string, string]> {
  const saved = join(await mkdtemp(join(tmpdir(), "vg-in-")), "in.json");
  const script = `let t="";process.stdin.on("data",d=>t+=d).on("end",()=>{require("fs").writeFileSync(${JSON.stringify(saved)},t);console.log(${JSON.stringify(JSON.stringify(answer))})})`;
  return [`"${process.execPath}" -e '${script}'`, saved];
}
