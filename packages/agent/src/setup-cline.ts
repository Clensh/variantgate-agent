/**
 * Adding the approval hook to Cline: a hook file of its own,
 * `~/.cline/hooks/PreToolUse` (`$CLINE_DIR/hooks` when that is set). Cline
 * runs it with bash before every tool call, and lets the call run when a
 * hook takes longer than 120 seconds or fails, so the file sets a wait that
 * ends well inside that.
 */

import { dirname, join } from "node:path";
import type { System } from "./command.js";
import type { Added, HookSpec } from "./setup-json.js";

/** Seconds the hook waits for a person: inside Cline's 120 s. */
const CLINE_WAIT = 90;
/** The same when npx starts the hook, leaving it time to find the package. */
const CLINE_NPX_WAIT = 75;
const WAIT_NAME = "VARIANTGATE_CLINE_HOOK_WAIT";
/** A line that runs the hook, as the file setup writes does. */
const CLINE_HOOK = /^\s*(?:exec\s|if answer=\$\().*\bhook cline(?=\s|\)|$)/mu;

const NO_BASH =
  "Cline runs a hook file with bash, which Windows does not have by default; the Cline guide shows how to add it there by hand";
const OTHER_HOOK =
  "it is another PreToolUse hook. Cline runs every PreToolUse file in the folder, so save the VariantGate one beside it as PreToolUse.sh";

/** The hook file's text: a bash script that runs the hook. */
function clineScript({ command, npx }: HookSpec): string {
  const seconds = npx ? CLINE_NPX_WAIT : CLINE_WAIT;
  return [
    "#!/bin/bash",
    "# VariantGate: a person approves each command, file change, web fetch and",
    "# MCP tool call Cline makes. Added by `variantgate setup cline`; delete",
    "# this file to stop asking.",
    `export ${WAIT_NAME}="\${${WAIT_NAME}:-${seconds}}"`,
    // Cline ignores a failed process or unreadable output. Only forward
    // the exact affirmative response emitted by clineAnswer on success.
    `if answer=$(${command}) && [[ "$answer" == '{"cancel":false}' ]]; then
  printf '%s\\n' "$answer"
else
  printf '%s\\n' '{"cancel":true,"errorMessage":"VariantGate: no approval. Check the inbox and hook installation."}'
fi`,
    "",
  ].join("\n");
}

/** The hook file, unless one is there already. */
export function addClineHook(text: string | undefined, spec: HookSpec): Added {
  if (spec.windows) {
    return { refused: NO_BASH };
  }
  if (text === undefined || text.trim() === "") {
    return { text: clineScript(spec) };
  }
  if (!CLINE_HOOK.test(text)) {
    return { refused: OTHER_HOOK };
  }
  if (!text.includes("if answer=$(")) {
    return {
      note: "This older Cline hook can let calls run if the command fails to start. Compare it with variantgate setup cline --print and update the file.",
      present: true,
    };
  }
  return { present: true };
}

export function clineEntry(spec: HookSpec): string {
  return clineScript(spec).trimEnd();
}

/** Cline's folder: `$CLINE_DIR`, else `~/.cline`. */
function clineHome({ env, home }: System): string {
  return env.CLINE_DIR || join(home, ".cline");
}

export function clinePath(system: System): string {
  return join(clineHome(system), "hooks", "PreToolUse");
}

const TWICE =
  "Cline also runs another VariantGate PreToolUse hook (in ~/Documents/Cline/Hooks, or a PreToolUse.sh beside this one), so each call would be asked about twice. Delete one of them.";

/** A warning about a second VariantGate hook Cline also runs. */
export async function clineWarning(
  system: System
): Promise<string | undefined> {
  const documents = join(system.home, "Documents", "Cline", "Hooks");
  const own = dirname(clinePath(system));
  const paths = [
    ...["PreToolUse", "PreToolUse.sh", "PreToolUse.bash"].map((name) =>
      join(documents, name)
    ),
    join(own, "PreToolUse.sh"),
    join(own, "PreToolUse.bash"),
  ];
  const texts = await Promise.all(
    paths.map((path) => system.files.read(path).catch(() => undefined))
  );
  return texts.some((text) => text !== undefined && CLINE_HOOK.test(text))
    ? TWICE
    : undefined;
}
