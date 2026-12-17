/**
 * Adding the approval hook to Codex's config.toml without a TOML parser: the
 * hook is a new `[[hooks.PreToolUse]]` entry appended at the end, which TOML
 * allows after any other table. A file that already defines its hooks some
 * other way, such as inline, is refused rather than guessed at.
 */

import type { Added, HookSpec } from "./setup-json.js";
import { tomlGates } from "./toml-hooks.js";

const CODEX_HOOK = /\bhook codex(?=\s|$)/u;

/**
 * Lines that define `hooks` or `PreToolUse` as a value, or `PreToolUse` as a
 * plain table, either of which an appended array of tables would clash with.
 */
const CLASHES = [
  /^\s*["']?hooks["']?\s*[.=]/mu,
  /^\s*["']?PreToolUse["']?\s*=/mu,
  /^\s*\[\s*["']?hooks["']?\s*\.\s*["']?PreToolUse["']?\s*\]/mu,
];

/** The hook entry for `command`, as Codex reads it. */
export function tomlEntry({ command, timeout }: HookSpec): string {
  return `[[hooks.PreToolUse]]
matcher = "^Bash$"
[[hooks.PreToolUse.hooks]]
type = "command"
command = ${JSON.stringify(command)}
timeout = ${timeout}
onFailure = "block"
`;
}

/** The config with the hook appended, unless one is there or it would clash. */
export function addTomlHook(text: string | undefined, spec: HookSpec): Added {
  const before = text ?? "";
  if (tomlGates(before, CODEX_HOOK)) {
    return {
      note: 'Check the existing VariantGate command in [[hooks.PreToolUse.hooks]]. Set onFailure = "block" next to command so a startup failure stops the shell command. Review and trust the hook under /hooks.',
      present: true,
    };
  }
  if (CLASHES.some((clash) => clash.test(before))) {
    return {
      refused: 'it already sets "hooks" in a way a new entry would clash with',
    };
  }
  const gap = before === "" || before.endsWith("\n") ? "" : "\n";
  const spacer = before === "" ? "" : "\n";
  return {
    text: `${before}${gap}${spacer}# Added by variantgate setup: shell commands wait for a yes.\n${tomlEntry(spec)}`,
  };
}
