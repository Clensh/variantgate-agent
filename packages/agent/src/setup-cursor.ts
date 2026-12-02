/**
 * Adding the approval hook to Cursor's `~/.cursor/hooks.json`: one entry
 * before every shell command and one before every MCP tool call, each with
 * `failClosed`, so a hook that cannot start or answer in time blocks the
 * call instead of letting it run, as Cursor would by default.
 */

import { join } from "node:path";
import type { System } from "./command.js";
import {
  type Added,
  type HookSpec,
  isObject,
  type Json,
  settingsOf,
} from "./setup-json.js";

/** The events the hook answers, in the order they are added. */
const EVENTS = ["beforeShellExecution", "beforeMCPExecution"] as const;
/** Seconds Cursor gives the hook: its own default is 60. */
const CURSOR_TIMEOUT_SECONDS = 150;
/** Seconds the hook waits for a person: inside the timeout above. */
const CURSOR_WAIT = 120;
/** The same when npx starts the hook, leaving it time to find the package. */
const CURSOR_NPX_WAIT = 100;
const CURSOR_HOOK = /\bhook cursor(?=\s|$)/u;
/** Matchers that pick every command or tool. */
const EVERYTHING = new Set([undefined, "", "*", ".*"]);

const NO_FAIL_CLOSED =
  'A VariantGate hook in hooks.json has no "failClosed": true, so when it cannot start or answer in time the call runs. Add "failClosed": true to its entries.';
const SOME_ONLY =
  "A VariantGate hook in hooks.json has a matcher, so only the commands it picks wait for a yes. Remove the matcher to ask about every one; setup adds no second entry, which would ask twice.";

/** One hook entry, as Cursor reads it. */
function cursorHook({ command, npx, windows }: HookSpec): Json {
  // Cursor runs hooks through PowerShell on Windows, which reads no prefix;
  // the hook's default wait (40 s) is inside Cursor's 60 s there.
  const seconds = npx ? CURSOR_NPX_WAIT : CURSOR_WAIT;
  const wait = windows ? "" : `VARIANTGATE_CURSOR_HOOK_WAIT=${seconds} `;
  return {
    command: `${wait}${command}`,
    failClosed: true,
    timeout: CURSOR_TIMEOUT_SECONDS,
  };
}

/** The entries under `event` that run this hook, for some calls or all. */
function ours(hooks: Json, event: string): Json[] {
  const entries = hooks[event];
  if (!Array.isArray(entries)) {
    return [];
  }
  return entries.filter(
    (entry): entry is Json =>
      isObject(entry) &&
      typeof entry.command === "string" &&
      CURSOR_HOOK.test(entry.command) &&
      entry.type !== "prompt"
  );
}

/** What to say about hook entries already there that ask less than ours. */
function noteOn(found: Json[]): string | undefined {
  const notes = [
    found.some((entry) => entry.failClosed !== true) && NO_FAIL_CLOSED,
    found.some(
      (entry) => !EVERYTHING.has(entry.matcher as string | undefined)
    ) && SOME_ONLY,
  ].filter((note): note is string => typeof note === "string");
  return notes.length > 0 ? notes.join(" ") : undefined;
}

/** The hooks file with the hook added to each event that lacks it. */
export function addCursorHook(text: string | undefined, spec: HookSpec): Added {
  const settings = settingsOf(text);
  if (typeof settings === "string") {
    return { refused: settings };
  }
  const version = settings.version ?? 1;
  if (version !== 1) {
    return { refused: `its "version" is ${JSON.stringify(version)}, not 1` };
  }
  const hooks = settings.hooks ?? {};
  if (!isObject(hooks)) {
    return { refused: 'its "hooks" is not an object' };
  }
  const added: Json = { ...hooks };
  const found: Json[] = [];
  for (const event of EVENTS) {
    const entries = hooks[event] ?? [];
    if (!Array.isArray(entries)) {
      return { refused: `its "hooks.${event}" is not a list` };
    }
    const present = ours(hooks, event);
    if (present.length === 0) {
      added[event] = [...entries, cursorHook(spec)];
    }
    found.push(...present);
  }
  const note = noteOn(found);
  const missing = EVENTS.some((event) => ours(hooks, event).length === 0);
  if (!missing) {
    return note ? { note, present: true } : { present: true };
  }
  const file = { ...settings, hooks: added, version: 1 };
  const written = `${JSON.stringify(file, null, 2)}\n`;
  return note ? { note, text: written } : { text: written };
}

/** The whole file to write when there is none, or to copy entries from. */
export function cursorEntry(spec: HookSpec): string {
  const hook = cursorHook(spec);
  const hooks = Object.fromEntries(EVENTS.map((event) => [event, [hook]]));
  return JSON.stringify({ hooks, version: 1 }, null, 2);
}

/** `~/.cursor/hooks.json`: the hooks for every project on this computer. */
export function cursorPath({ home }: System): string {
  return join(home, ".cursor", "hooks.json");
}

/**
 * Cursor runs Claude Code's hooks too (Third-Party Imports, on by default),
 * so with the VariantGate hook in both every shell command is asked twice.
 */
export const CLAUDE_ALSO_ASKS =
  "Your Claude Code settings run the VariantGate hook too, and Cursor runs Claude Code's hooks as well, so each shell command and MCP call would be asked about twice. In Cursor, turn off Settings > Agents > Third-Party Imports, or remove that hook if you no longer use Claude Code.";

/** The reverse: Cursor's hooks run VariantGate while Claude Code's do too. */
export const CURSOR_ALSO_ASKS =
  "Cursor's hooks.json runs the VariantGate hook too, and Cursor runs Claude Code's hooks as well, so in Cursor each shell command would be asked about twice. In Cursor, turn off Settings > Agents > Third-Party Imports.";

/** Whether Cursor's hooks file runs the VariantGate hook for any event. */
export function cursorRunsHook(text: string | undefined): boolean {
  const settings = settingsOf(text);
  if (typeof settings === "string" || !isObject(settings.hooks)) {
    return false;
  }
  const { hooks } = settings;
  return EVENTS.some((event) => ours(hooks, event).length > 0);
}
