/**
 * What the hook that `variantgate setup` writes runs: the installed
 * `variantgate`, by its absolute path so the agent's own PATH does not
 * matter, when the shell would run this package's; else the same pinned
 * version through npx, which needs nothing installed.
 */

import { isAbsolute, join } from "node:path";
import type { Io } from "./cli.js";
import { ranThroughNpx } from "./command-name.js";
import type { HookSpec } from "./setup-json.js";
import type { Tool } from "./setup-targets.js";
import { NPX_COMMAND } from "./version.js";

/** The hook timeout Claude Code and Codex get unless the wait needs longer. */
export const HOOK_TIMEOUT_SECONDS = 180;
/** Room after the hook's wait for its grace, its withdrawal and starting up. */
const TIMEOUT_MARGIN_SECONDS = 15;
/** The same, with time for npx to find or fetch the package first. */
const NPX_MARGIN_SECONDS = 45;
/**
 * PATH folders that last only as long as one command, such as the ones
 * npx, npm exec, pnpm dlx and bunx add, or that belong to one project.
 */
const PASSING = /node_modules|[/\\]_npx[/\\]|bunx/u;

/**
 * The `variantgate` the shell would run, by its absolute path, when it is
 * the very file running now (so the hook is this version, which reads the
 * saved key) and sits in a lasting folder; otherwise `undefined`. On
 * Windows the running file is never the `.cmd` shim, so it is npx there.
 */
export async function installed(io: Io): Promise<string | undefined> {
  if (io.platform === "win32") {
    return undefined;
  }
  const paths = (io.env.PATH ?? "")
    .split(":")
    .filter((folder) => isAbsolute(folder) && !PASSING.test(folder))
    .map((folder) => join(folder, "variantgate"));
  const found = await Promise.all(
    paths.map((candidate) => io.files.read(candidate).catch(() => undefined))
  );
  const first = paths[found.findIndex((text) => text !== undefined)];
  return first === io.script ? first : undefined;
}

/** `text` as one word for a POSIX shell. */
function quoted(text: string): string {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

/** The hook to add for `tool`. */
export async function hookSpec(io: Io, tool: Tool): Promise<HookSpec> {
  const path = ranThroughNpx(io) ? undefined : await installed(io);
  const wait = Number(io.env.VARIANTGATE_HOOK_WAIT);
  const margin = path ? TIMEOUT_MARGIN_SECONDS : NPX_MARGIN_SECONDS;
  const needed = Number.isInteger(wait) && wait > 0 ? wait + margin : 0;
  return {
    command: `${path ? quoted(path) : NPX_COMMAND} hook ${tool}`,
    npx: !path,
    timeout: Math.max(HOOK_TIMEOUT_SECONDS, needed),
    windows: io.platform === "win32",
  };
}
