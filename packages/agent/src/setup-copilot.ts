/**
 * Adding the approval hook to GitHub Copilot CLI: its own file,
 * `~/.copilot/hooks/variantgate.json`, with one `preToolUse` entry for
 * every tool but the ones that only look. Copilot lets a call run when a
 * hook runs out of time, so the entry gives the hook 150 seconds and the
 * hook answers inside its wait.
 */

import { join } from "node:path";
import type { System } from "./command.js";
import { COPILOT_HOOK_WAIT_SECONDS, COPILOT_MATCHER } from "./hook-copilot.js";
import {
  type Added,
  type HookSpec,
  isObject,
  type Json,
  picks,
  settingsOf,
} from "./setup-json.js";

const EVENT = "preToolUse";
/** Seconds Copilot gives the hook: its own default is 30. */
const COPILOT_TIMEOUT_SECONDS = 150;
/** Copilot's own hook timeout, for an entry that sets none. */
const DEFAULT_TIMEOUT_SECONDS = 30;
/** Seconds the hook waits for a person: inside the timeout above. */
const COPILOT_WAIT = 120;
/** The same when npx starts the hook, leaving it time to find the package. */
const COPILOT_NPX_WAIT = 100;
/** Room the hook needs besides its wait: reading, grace, withdrawal, start. */
const AFTER_WAIT_SECONDS = 20;
const WAIT_NAME = "VARIANTGATE_COPILOT_HOOK_WAIT";
const COPILOT_HOOK = /\bhook copilot(?=\s|$)/u;
/** Tools the hook must be run for: a shell command, a file, an MCP tool. */
const MUST_PICK = ["bash", "powershell", "create", "edit", "shop-refund"];

const SOME_ONLY =
  "A VariantGate hook in Copilot's hooks has a matcher that leaves out shell commands, file changes or MCP tools, so those run without a yes. Use the matcher from the Copilot CLI guide; setup adds no second entry, which would ask twice.";
const TOO_SHORT =
  "A VariantGate hook in Copilot's hooks can wait longer than its timeoutSec allows, and Copilot lets a call run when a hook runs out of time. Keep its timeoutSec at least 20 seconds longer than VARIANTGATE_COPILOT_HOOK_WAIT, such as 150 and 120.";

/** One hook entry, as Copilot CLI reads it. */
function copilotHook({ command, npx }: HookSpec): Json {
  const seconds = npx ? COPILOT_NPX_WAIT : COPILOT_WAIT;
  // `env` works in bash and PowerShell alike, unlike a `NAME=value` prefix.
  return {
    command,
    env: { [WAIT_NAME]: String(seconds) },
    matcher: COPILOT_MATCHER,
    timeoutSec: COPILOT_TIMEOUT_SECONDS,
    type: "command",
  };
}

/** The commands an entry runs: Copilot copies `command` to the others. */
function commandsOf(entry: Json): string[] {
  return [entry.command, entry.bash, entry.powershell].filter(
    (value): value is string => typeof value === "string"
  );
}

/** The entries under `preToolUse` that run this hook. */
function ours(hooks: Json): Json[] {
  const entries = hooks[EVENT];
  if (!Array.isArray(entries)) {
    return [];
  }
  return entries.filter(
    (entry): entry is Json =>
      isObject(entry) &&
      (entry.type === undefined || entry.type === "command") &&
      commandsOf(entry).some((command) => COPILOT_HOOK.test(command))
  );
}

/** The seconds an entry gives the hook, and the seconds the hook waits. */
function timesOf(entry: Json): [number, number] {
  const timeout = Number(entry.timeoutSec ?? entry.timeout);
  const env = isObject(entry.env) ? entry.env : {};
  const wait = Number(env[WAIT_NAME]);
  return [
    Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_TIMEOUT_SECONDS,
    Number.isInteger(wait) && wait > 0 ? wait : COPILOT_HOOK_WAIT_SECONDS,
  ];
}

/** What to say about hook entries already there that ask less than ours. */
function noteOn(found: Json[]): string | undefined {
  const narrow = found.some((entry) =>
    MUST_PICK.some((tool) => !picks(entry.matcher, tool, true))
  );
  const short = found.some((entry) => {
    const [timeout, wait] = timesOf(entry);
    return wait + AFTER_WAIT_SECONDS > timeout;
  });
  const notes = [narrow && SOME_ONLY, short && TOO_SHORT].filter(
    (note): note is string => typeof note === "string"
  );
  return notes.length > 0 ? notes.join(" ") : undefined;
}

/** The hooks file with the hook added, unless it runs the hook already. */
export function addCopilotHook(
  text: string | undefined,
  spec: HookSpec
): Added {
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
  const entries = hooks[EVENT] ?? [];
  if (!Array.isArray(entries)) {
    return { refused: `its "hooks.${EVENT}" is not a list` };
  }
  const found = ours(hooks);
  if (found.length > 0) {
    const note = noteOn(found);
    return note ? { note, present: true } : { present: true };
  }
  const file = {
    ...settings,
    hooks: { ...hooks, [EVENT]: [...entries, copilotHook(spec)] },
    version: 1,
  };
  return { text: `${JSON.stringify(file, null, 2)}\n` };
}

/** The whole file to write when there is none, or to copy the entry from. */
export function copilotEntry(spec: HookSpec): string {
  const file = { hooks: { [EVENT]: [copilotHook(spec)] }, version: 1 };
  return JSON.stringify(file, null, 2);
}

/** Copilot's folder: `$COPILOT_HOME`, else `~/.copilot`. */
function copilotHome({ env, home }: System): string {
  return env.COPILOT_HOME || join(home, ".copilot");
}

/** `~/.copilot/hooks/variantgate.json`: hooks for every folder. */
export function copilotPath(system: System): string {
  return join(copilotHome(system), "hooks", "variantgate.json");
}

const ALL_OFF =
  'Copilot\'s settings.json has "disableAllHooks": true, so Copilot runs no hook, this one included, and no call waits for a yes. Remove that line to turn hooks back on.';
const TWICE =
  "Copilot's settings.json runs the VariantGate hook too, so each call would be asked about twice. Remove the preToolUse entry from settings.json, or delete hooks/variantgate.json.";

/** A warning about Copilot's own settings.json, if it needs one. */
export async function copilotWarning(
  system: System
): Promise<string | undefined> {
  const path = join(copilotHome(system), "settings.json");
  const text = await system.files.read(path).catch(() => "");
  const settings = settingsOf(text);
  if (typeof settings === "string") {
    return;
  }
  if (settings.disableAllHooks === true) {
    return ALL_OFF;
  }
  return isObject(settings.hooks) && ours(settings.hooks).length > 0
    ? TWICE
    : undefined;
}
