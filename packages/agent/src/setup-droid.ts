/**
 * Adding the approval hook to Factory Droid: one `PreToolUse` group in
 * `~/.factory/settings.json` for every tool but the ones that only look.
 * Droid lets a call run when a hook runs out of time (about a minute unless
 * its `timeout` says more), so the group gets 150 seconds and the hook
 * answers inside them.
 */

import { join } from "node:path";
import type { System } from "./command.js";
import { DROID_MATCHER, DROID_MAX_WAIT_SECONDS } from "./hook-droid.js";
import {
  type Added,
  addJsonHook,
  type HookSpec,
  isObject,
  type Json,
  picks,
} from "./setup-json.js";

const EVENT = "PreToolUse";
/** Seconds Droid gives the hook: its wait, start-up through npx and withdrawal. */
const DROID_TIMEOUT_SECONDS = 150;
/** Room the hook needs besides its wait: start, reading, grace, withdrawal. */
const AFTER_WAIT_SECONDS = 40;
const DROID_HOOK = /\bhook droid(?=\s|$)/u;

/** Tools the hook must be run for: a shell command, a file, a fetch, an MCP tool. */
const MUST_PICK = [
  "Execute",
  "Create",
  "Edit",
  "FetchUrl",
  "my-shop___refund_order",
];

const SOME_ONLY =
  "A VariantGate hook in Droid's settings has a matcher that leaves out shell commands, file changes, web fetches or MCP tools, so those run without a yes. Use the matcher from the Factory Droid guide; setup adds no second entry, which would ask twice.";
const TOO_SHORT = `A VariantGate hook in Droid's settings has a timeout shorter than its wait, and Droid lets a call run when a hook runs out of time. Set its timeout to ${DROID_TIMEOUT_SECONDS}.`;

/** The group setup adds, as Droid reads it. */
function droidGroup({ command }: HookSpec): Json {
  return {
    hooks: [{ command, timeout: DROID_TIMEOUT_SECONDS, type: "command" }],
    matcher: DROID_MATCHER,
  };
}

/** The hooks in a group that run this one, with the group's matcher. */
function oursIn(group: unknown): [unknown, Json][] {
  if (!(isObject(group) && Array.isArray(group.hooks))) {
    return [];
  }
  return group.hooks
    .filter(
      (hook): hook is Json =>
        isObject(hook) &&
        hook.type === "command" &&
        typeof hook.command === "string" &&
        DROID_HOOK.test(hook.command)
    )
    .map((hook) => [group.matcher, hook]);
}

/**
 * Whether the hook's timeout leaves room for the longest wait. A missing
 * one is about 60 seconds, and one that is not a number counts as missing.
 */
function tooShort(hook: Json): boolean {
  const { timeout } = hook;
  const given = typeof timeout === "number" && timeout > 0 ? timeout : 60;
  return DROID_MAX_WAIT_SECONDS + AFTER_WAIT_SECONDS > given;
}

/** What to say about hooks already there that ask less than ours. */
function noteOn(found: [unknown, Json][]): string | undefined {
  // Droid compares a matcher with the whole tool name.
  const narrow = found.some(([matcher]) =>
    MUST_PICK.some((tool) => !picks(matcher, tool, true))
  );
  const short = found.some(([, hook]) => tooShort(hook));
  const notes = [narrow && SOME_ONLY, short && TOO_SHORT].filter(
    (note): note is string => typeof note === "string"
  );
  return notes.length > 0 ? notes.join(" ") : undefined;
}

/** The settings with the hook added, unless they run the hook already. */
export function addDroidHook(text: string | undefined, spec: HookSpec): Added {
  return addJsonHook(text, EVENT, droidGroup(spec), (hooks) => {
    const groups = hooks[EVENT];
    const found = Array.isArray(groups) ? groups.flatMap(oursIn) : [];
    if (found.length === 0) {
      return;
    }
    const note = noteOn(found);
    return note ? { note, present: true } : { present: true };
  });
}

/** The group to add, inside the settings it goes in. */
export function droidEntry(spec: HookSpec): string {
  return JSON.stringify({ hooks: { [EVENT]: [droidGroup(spec)] } }, null, 2);
}

/** `~/.factory/settings.json`, where Droid keeps its hooks. */
export function droidPath({ home }: System): string {
  return join(home, ".factory", "settings.json");
}
