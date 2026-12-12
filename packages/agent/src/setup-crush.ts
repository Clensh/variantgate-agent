/**
 * Adding the approval hook to Crush: a plugin file of its own,
 * `~/.config/crush/plugins/variantgate.sh` (under `$CRUSH_GLOBAL_CONFIG` or
 * `$XDG_CONFIG_HOME/crush` when one is set), which Crush runs on start like
 * a `crushrc`. Its one `hook add PreToolUse` line runs `variantgate hook
 * crush` for every tool but the ones that only look.
 *
 * Crush lets a call run when a hook cannot start, exits with an unexpected
 * code or outlives its timeout (checked with Crush 1.0.0). So the command
 * blocks the call itself (exit 2) when Node.js is missing, the hook gets 150
 * seconds and answers inside them (`hook-crush.ts`).
 */

import { join } from "node:path";
import type { System } from "./command.js";
import { CRUSH_LOOK_ONLY } from "./hook-crush.js";
import type { Added, HookSpec } from "./setup-json.js";
import type { Target } from "./setup-targets.js";

/** Seconds Crush gives the hook: its wait, start-up through npx and withdrawal. */
export const CRUSH_TIMEOUT_SECONDS = 150;

const HEADER = "# VariantGate for Crush";
const CRUSH_HOOK = /\bhook crush(?=\s|'|$)/u;

const NO_NODE =
  "VariantGate: Node.js was not found, so this call was blocked. Install Node.js 20 or later.";

/** Text inside a single-quoted shell word. */
function singleQuoted(text: string): string {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

/**
 * The shell command Crush runs: tools that only look end here, before
 * Node.js starts; without Node.js the call is blocked, never let through.
 */
export function crushCommand(command: string): string {
  const look = CRUSH_LOOK_ONLY.join("|");
  return [
    `case "$CRUSH_TOOL_NAME" in ${look}) exit 0 ;; esac`,
    `command -v node >/dev/null 2>&1 || { echo "${NO_NODE}" >&2; exit 2; }`,
    command,
  ].join("; ");
}

/** The whole plugin file. */
function crushScript({ command }: HookSpec): string {
  return `${HEADER}: a person approves each shell command, file change,
# web fetch, subagent and MCP tool call. Anything but a yes blocks it.
# Written by \`variantgate setup crush\`. To undo, delete this file.
hook add PreToolUse \\
  --name variantgate \\
  --timeout ${CRUSH_TIMEOUT_SECONDS} \\
  --command ${singleQuoted(crushCommand(command))}
`;
}

const OTHER_FILE =
  "it is a plugin VariantGate did not write; Crush runs every .sh file in that folder";
const EDITED =
  "The VariantGate plugin there differs from what setup writes, so it was left as it is. To replace it, delete it and run setup again.";

/** The plugin file, unless one of ours is there already. */
export function addCrushPlugin(
  text: string | undefined,
  spec: HookSpec
): Added {
  const script = crushScript(spec);
  if (text === undefined || text.trim() === "") {
    return { text: script };
  }
  const normal = text.replaceAll("\r\n", "\n");
  if (!(normal.startsWith(HEADER) && CRUSH_HOOK.test(normal))) {
    return { refused: OTHER_FILE };
  }
  return normal === script
    ? { present: true }
    : { note: EDITED, present: true };
}

export function crushEntry(spec: HookSpec): string {
  return crushScript(spec).trimEnd();
}

/**
 * Crush's own folder: `$CRUSH_GLOBAL_CONFIG`, else `$XDG_CONFIG_HOME/crush`,
 * else `~/.config/crush` (on Windows too).
 */
function crushHome({ env, home }: System): string {
  if (env.CRUSH_GLOBAL_CONFIG) {
    return env.CRUSH_GLOBAL_CONFIG;
  }
  return join(env.XDG_CONFIG_HOME || join(home, ".config"), "crush");
}

export function crushPath(system: System): string {
  return join(crushHome(system), "plugins", "variantgate.sh");
}

export const CRUSH_TARGET: Target = {
  add: addCrushPlugin,
  entry: crushEntry,
  name: "Crush",
  next: "Start Crush again. Every shell command, file change, web fetch, subagent and MCP tool call it makes now waits for a yes, with --yolo, -yy and crush run too; a no blocks that call and tells the model why. A subagent's own tool calls are not checked by Crush hooks, so approve a subagent only for a task you would let it do alone.",
  ownFile: true,
  path: crushPath,
};
