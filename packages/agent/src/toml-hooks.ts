/**
 * Reading Codex's `[[hooks.PreToolUse]]` entries well enough to tell whether
 * one already runs the approval hook for shell commands. Only the plain
 * forms `variantgate setup` and the guides write are read; anything else
 * counts as no hook, so the hook is added rather than wrongly assumed.
 */

import { picks } from "./setup-json.js";

const HEADER = /^\s*\[\[?\s*(?<name>[^\]]+?)\s*\]\]?\s*(?:#.*)?$/u;
const VALUE =
  /^\s*(?<key>matcher|command)\s*=\s*(?<quote>["'])(?<value>.*)\k<quote>\s*(?:#.*)?$/u;
const QUOTED = /"(?:[^"\\]|\\.)*"|'[^']*'/gu;
const COMMENT = /#.*$/u;
const KEY_NOISE = /["'\s]/gu;
const ENTRY = "hooks.PreToolUse";
const ITS_HOOKS = "hooks.PreToolUse.hooks";

interface Entry {
  commands: string[];
  matcher?: string;
}

interface Section {
  lines: string[];
  name: string;
}

/** How many more `[` than `]` a line opens, leaving out quoted text. */
function depth(line: string): number {
  const bare = line.replace(QUOTED, "").replace(COMMENT, "");
  return (bare.match(/\[/gu)?.length ?? 0) - (bare.match(/\]/gu)?.length ?? 0);
}

/**
 * The file cut at each table header; lines before the first belong to "".
 * Lines inside a value's multi-line array are never headers. Header names
 * are read without quotes or spaces, so `hooks."PreToolUse"` is the same.
 */
function sections(text: string): Section[] {
  const found: Section[] = [{ lines: [], name: "" }];
  let open = 0;
  for (const line of text.split("\n")) {
    const name = open > 0 ? undefined : HEADER.exec(line)?.groups?.name;
    if (name === undefined) {
      open = Math.max(0, open + depth(line));
      found.at(-1)?.lines.push(line);
    } else {
      found.push({ lines: [], name: name.replace(KEY_NOISE, "") });
    }
  }
  return found;
}

/** The plain `key = "value"` values for `key` in a section. */
function values(section: Section, key: string): string[] {
  return section.lines.flatMap((line) => {
    const value = VALUE.exec(line)?.groups;
    return value?.key === key ? [value.value ?? ""] : [];
  });
}

/** The PreToolUse entries, each with its matcher and its hooks' commands. */
function entries(text: string): Entry[] {
  const found: Entry[] = [];
  let current: Entry | undefined;
  for (const section of sections(text)) {
    if (section.name === ENTRY) {
      current = { commands: [], matcher: values(section, "matcher")[0] };
      found.push(current);
    } else if (section.name === ITS_HOOKS && current) {
      current.commands.push(...values(section, "command"));
    } else {
      current = undefined;
    }
  }
  return found;
}

/** Whether an entry for shell commands (Bash) runs `command`. */
export function tomlGates(text: string, command: RegExp): boolean {
  return entries(text).some(
    (entry) =>
      picks(entry.matcher, "Bash") &&
      entry.commands.some((line) => command.test(line))
  );
}
