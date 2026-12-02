/**
 * What differs for Kilo (the Kilo Code CLI), which is built from OpenCode:
 * the same plugin, written to `~/.config/kilo/plugins/variantgate.js` by
 * `variantgate setup kilo`, runs `variantgate hook kilo` and reads the same
 * answer (see `hook-opencode.ts`). Checked with Kilo 7.8.32: it loads
 * plugins from `plugins/` and `plugin/` in its own folder, not OpenCode's,
 * names MCP tools as OpenCode does, and passes a subagent's calls through
 * the plugin too.
 */

import type { OpencodeCall } from "./hook-opencode.js";
import { OPENCODE_LOOK_ONLY, opencodeBeforeAsking } from "./hook-opencode.js";

/**
 * Kilo's tools that only look: OpenCode's, and Kilo's own that search its
 * models, read the board its subagents share, list its scheduled tasks or
 * search past sessions. Everything else waits for a yes, Kilo's tools that
 * run a background process, schedule a later run, post to the board or link
 * a pull request included.
 */
export const KILO_LOOK_ONLY = [
  ...OPENCODE_LOOK_ONLY,
  "agent_manager_models",
  "board_read",
  "cron_list",
  "kilo_local_recall",
] as const;

const LOOK_ONLY: ReadonlySet<string> = new Set(KILO_LOOK_ONLY);

/** The answer for a Kilo call settled without asking, else `undefined`. */
export function kiloBeforeAsking(call: OpencodeCall) {
  return opencodeBeforeAsking(call, LOOK_ONLY, "Kilo");
}
