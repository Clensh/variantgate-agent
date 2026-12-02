/**
 * Adding the approval hook to Qwen Code: one `PreToolUse` group in
 * `~/.qwen/settings.json` (`$QWEN_HOME/settings.json`) for every tool but
 * the ones that only look. Qwen Code lets a call run when a hook has not
 * answered after 60 seconds, whatever the hook's `timeout` says, so the hook
 * answers inside 60 seconds.
 */

import { isAbsolute, join, resolve } from "node:path";
import type { System } from "./command.js";
import {
  QWEN_HOOK_WAIT_SECONDS,
  QWEN_MATCHER,
  QWEN_MAX_WAIT_SECONDS,
} from "./hook-qwen.js";
import {
  type Added,
  addJsonHook,
  type HookSpec,
  isObject,
  type Json,
  picks,
  settingsOf,
} from "./setup-json.js";

const EVENT = "PreToolUse";
/** Seconds Qwen Code waits for a hook's answer, also when its timeout is longer. */
const QWEN_TIMEOUT_SECONDS = 60;
/** Qwen Code reads a command hook's timeout of 1000 or more as milliseconds. */
const MILLISECONDS_FROM = 1000;
const MS_PER_SECOND = 1000;
/** Seconds the hook waits for a person: inside the 60 above. */
const QWEN_WAIT = 30;
/** The same when npx starts the hook, leaving it time to find the package. */
const QWEN_NPX_WAIT = 25;
/** Room the hook needs besides its wait: reading, grace, withdrawal, start. */
const AFTER_WAIT_SECONDS = 25;
const WAIT_NAME = "VARIANTGATE_QWEN_HOOK_WAIT";
const QWEN_HOOK = /\bhook qwen-code(?=\s|$)/u;

/**
 * Tools the hook must be run for, with the Claude Code name Qwen Code also
 * accepts in a matcher: a shell command, a file, an MCP tool.
 */
const MUST_PICK: [string, string | undefined][] = [
  ["run_shell_command", "Bash"],
  ["write_file", "Write"],
  ["edit", "Edit"],
  ["notebook_edit", "NotebookEdit"],
  ["web_fetch", "WebFetch"],
  ["mcp__shop__refund_order", undefined],
];

const SOME_ONLY =
  "A VariantGate hook in Qwen Code's settings has a matcher that leaves out shell commands, file changes, web fetches or MCP tools, so those run without a yes. Use the matcher from the Qwen Code guide; setup adds no second entry, which would ask twice.";
const TOO_SHORT = `A VariantGate hook in Qwen Code's settings can wait longer than its timeout allows, and Qwen Code lets a call run when a hook runs out of time, after 60 seconds at most. Set its timeout to 60 and ${WAIT_NAME} to 30 or less.`;
const ALL_OFF =
  'These settings have "disableAllHooks": true, so Qwen Code runs no hook, this one included, and no call waits for a yes. Remove that line to turn hooks back on.';

/** The group setup adds, as Qwen Code reads it. */
function qwenGroup({ command, npx }: HookSpec): Json {
  const seconds = npx ? QWEN_NPX_WAIT : QWEN_WAIT;
  // `env` works in bash and PowerShell alike, unlike a `NAME=value` prefix.
  return {
    hooks: [
      {
        command,
        env: { [WAIT_NAME]: String(seconds) },
        name: "variantgate",
        timeout: QWEN_TIMEOUT_SECONDS,
        type: "command",
      },
    ],
    matcher: QWEN_MATCHER,
  };
}

/** Whether `matcher` picks `tool`, by its own id or the Claude Code name. */
function picksQwen(
  matcher: unknown,
  [tool, alias]: [string, string | undefined]
): boolean {
  if (matcher === ".*" || picks(matcher, tool)) {
    return true;
  }
  // Aliases are compared whole, one name of a `|` list at a time.
  return (
    alias !== undefined &&
    typeof matcher === "string" &&
    matcher.split("|").some((entry) => entry.trim() === alias)
  );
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
        // Qwen Code skips a hook without a type, so it does not count.
        hook.type === "command" &&
        typeof hook.command === "string" &&
        QWEN_HOOK.test(hook.command)
    )
    .map((hook) => [group.matcher, hook]);
}

/**
 * The seconds a hook gets, never more than the 60 Qwen Code waits, and the
 * seconds it waits, never more than the hook's own cap.
 */
function timesOf(hook: Json): [number, number] {
  const given = Number(hook.timeout);
  const valid = Number.isFinite(given) && given > 0;
  const timeout = given >= MILLISECONDS_FROM ? given / MS_PER_SECOND : given;
  const env = isObject(hook.env) ? hook.env : {};
  const wait = Number(env[WAIT_NAME]);
  return [
    valid ? Math.min(timeout, QWEN_TIMEOUT_SECONDS) : QWEN_TIMEOUT_SECONDS,
    Number.isInteger(wait) && wait > 0
      ? Math.min(wait, QWEN_MAX_WAIT_SECONDS)
      : QWEN_HOOK_WAIT_SECONDS,
  ];
}

/** What to say about hooks already there that ask less than ours. */
function noteOn(found: [unknown, Json][]): string | undefined {
  const narrow = found.some(([matcher]) =>
    MUST_PICK.some((tool) => !picksQwen(matcher, tool))
  );
  const short = found.some(([, hook]) => {
    const [timeout, wait] = timesOf(hook);
    return wait + AFTER_WAIT_SECONDS > timeout;
  });
  const notes = [narrow && SOME_ONLY, short && TOO_SHORT].filter(
    (note): note is string => typeof note === "string"
  );
  return notes.length > 0 ? notes.join(" ") : undefined;
}

/** The settings with the hook added, unless they run the hook already. */
export function addQwenHook(text: string | undefined, spec: HookSpec): Added {
  const added = addJsonHook(text, EVENT, qwenGroup(spec), (hooks) => {
    const groups = hooks[EVENT];
    const found = Array.isArray(groups) ? groups.flatMap(oursIn) : [];
    if (found.length === 0) {
      return;
    }
    const note = noteOn(found);
    return note ? { note, present: true } : { present: true };
  });
  const settings = settingsOf(text);
  const off = typeof settings !== "string" && settings.disableAllHooks === true;
  if (!off || "refused" in added) {
    return added;
  }
  return { ...added, note: [added.note, ALL_OFF].filter(Boolean).join(" ") };
}

/** The group to add, inside the settings it goes in. */
export function qwenEntry(spec: HookSpec): string {
  return JSON.stringify({ hooks: { [EVENT]: [qwenGroup(spec)] } }, null, 2);
}

/**
 * `settings.json` in Qwen Code's folder: `$QWEN_HOME` (a leading `~` is the
 * home folder), else `~/.qwen`. Qwen Code reads a relative `$QWEN_HOME`
 * from the folder it starts in; setup reads it from the folder setup runs
 * in, so run it from there.
 */
export function qwenPath({ env, home }: System): string {
  const set = env.QWEN_HOME ?? "";
  if (set === "") {
    return join(home, ".qwen", "settings.json");
  }
  if (set === "~" || set.startsWith("~/")) {
    return join(home, set.slice(1), "settings.json");
  }
  return join(isAbsolute(set) ? set : resolve(set), "settings.json");
}
