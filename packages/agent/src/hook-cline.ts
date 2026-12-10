/**
 * What differs for Cline's `PreToolUse` hook (Cline CLI 3).
 *
 * Cline runs every file named `PreToolUse` (with no extension, or one of a
 * fixed list such as `.sh` or `.py`) in its hook folders, `~/.cline/hooks`
 * among them, before every tool call: there is no matcher, so the hook
 * itself lets the tools that only look go ahead. It sends `{ tool_call:
 * { name, input }, preToolUse: { toolName, parameters }, workspaceRoots }`
 * and reads `{ cancel, errorMessage }` from the hook's whole output, which
 * must be one JSON value (Cline 3.0.76: a line printed before it makes the
 * output unreadable, and the call runs), so this hook prints nothing else.
 * `cancel: true` stops the whole task, not only the call; Cline has no way
 * for a hook to skip one call. Cline never reads the exit code. A hook that
 * runs out of time (120 seconds), crashes without printing, or prints
 * something that is not JSON is ignored, and the call goes ahead, so this
 * hook prints its answer well inside that time.
 * An MCP tool reaches the hook as `<server>__<tool>`, with characters other
 * than letters, digits, `_` and `-` made `_`. A name with one `__` is split
 * there into `mcp.<server>.<tool>`, the shape the other hooks send; with
 * more than one, the server cannot be told apart from the tool, so the
 * whole name is the action.
 */

import { mcpAction, namedAction } from "./mcp-action.js";
import type { ApprovalRequest } from "./types.js";

/**
 * How long the Cline hook waits for a person by default: inside Cline's
 * fixed hook timeout of 120 seconds, with room for npx, the grace and the
 * withdrawal. `VARIANTGATE_CLINE_HOOK_WAIT` changes it; the hook file
 * `variantgate setup cline` writes sets it.
 */
export const CLINE_HOOK_WAIT_SECONDS = 75;

/**
 * The longest wait the hook keeps to, whatever the variable says: with the
 * grace, the withdrawal and the start through npx after it (up to about 20
 * seconds), it still answers inside Cline's 120 seconds, which a longer wait
 * would outlive, letting the call run.
 */
export const CLINE_MAX_WAIT_SECONDS = 90;

/**
 * Cline's tools that only look, or only talk to the person or end the task:
 * the hook lets them go ahead without asking. Every other tool, including
 * any added later and every MCP tool, waits for a yes.
 */
export const CLINE_LOOK_ONLY = new Set([
  "read_files",
  "search_codebase",
  "ask_question",
  "submit_and_exit",
]);

const MAX_SUMMARY_COMMANDS = 5;

/** What Cline sends its `PreToolUse` hook on stdin. */
export interface ClineCall {
  hookName?: unknown;
  preToolUse?: unknown;
  tool_call?: unknown;
  workspaceRoots?: unknown;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** The tool's name and input, or `undefined` if the call cannot be read. */
export function clineTool(
  call: ClineCall
): [string, Record<string, unknown>] | undefined {
  const tool = record(call.tool_call);
  const name = tool?.name;
  if (typeof name !== "string" || name.trim() === "") {
    return undefined;
  }
  const input = tool?.input;
  return [name, record(input) ?? (input === undefined ? {} : { input })];
}

const EDGE_UNDERSCORE = /^_|_$/u;

/** Characters that make one argument read as several, or as shell syntax. */
const NEEDS_QUOTES = /[\s'"$`\\;|&<>()*?#~{}[\]]|^$/u;

/** An argument as a person should read it: quoted when it would split. */
function shellWord(arg: string): string {
  return NEEDS_QUOTES.test(arg) ? JSON.stringify(arg) : arg;
}

/** The commands a `run_commands` call runs, as Cline reads its input. */
export function clineCommands(input: Record<string, unknown>): string[] {
  const listed = input.commands ?? input.command ?? input.cmd ?? input.input;
  const items = Array.isArray(listed) ? listed : [listed];
  return items
    .filter((item) => item !== undefined && item !== null)
    .map((item) => {
      if (typeof item === "string") {
        return item;
      }
      const shape = record(item);
      const args = Array.isArray(shape?.args)
        ? shape.args.map((arg) => shellWord(String(arg)))
        : [];
      return [String(shape?.command ?? JSON.stringify(item)), ...args].join(
        " "
      );
    });
}

function shellSummary(commands: string[]): string {
  if (commands.length === 0) {
    return "Run a command the hook could not read";
  }
  const shown = commands.slice(0, MAX_SUMMARY_COMMANDS).join("; ");
  const more = commands.length - MAX_SUMMARY_COMMANDS;
  const rest = more > 0 ? ` (and ${more} more)` : "";
  return commands.length === 1
    ? `Run the command: ${shown}`
    : `Run ${commands.length} commands: ${shown}${rest}`;
}

/** The action and summary for one of Cline's tools. */
export function describeClineTool(
  name: string,
  input: Record<string, unknown>
): [string, string] {
  const field = (key: string) =>
    typeof input[key] === "string" ? input[key] : "";
  if (name === "run_commands") {
    return ["shell.run", shellSummary(clineCommands(input))];
  }
  if (name === "editor") {
    const inserts =
      input.insert_line !== undefined && input.insert_line !== null;
    const creates = input.old_text === undefined && !inserts;
    return creates
      ? ["file.write", `Write or create the file ${field("path")}`]
      : ["file.edit", `Edit the file ${field("path")}`];
  }
  if (name === "apply_patch") {
    return ["file.edit", "Apply a patch to the files"];
  }
  if (name === "fetch_web_content") {
    const requests = Array.isArray(input.requests) ? input.requests : [input];
    const urls = requests
      .map((item) => record(item)?.url)
      .filter((url): url is string => typeof url === "string" && url !== "");
    return [
      "web.fetch",
      urls.length > 0
        ? `Fetch ${urls.join(", ")}`
        : "Fetch an address the hook could not read",
    ];
  }
  const parts = name.split("__");
  // `a___b` could be server `a_` or tool `_b`: only a clean split is used.
  const clean = parts.every((part) => part && !EDGE_UNDERSCORE.test(part));
  const [server = "", tool = ""] = parts;
  if (parts.length === 2 && clean) {
    return [
      mcpAction(server, tool),
      `Use ${tool} from the ${server} MCP server`,
    ];
  }
  if (parts.length > 1) {
    return [namedAction("mcp", name), `Use the MCP tool ${name}`];
  }
  return [namedAction("tool", name), `Use the ${name} tool`];
}

/** The approval request for a Cline tool call, with its workspace folder. */
export function clineRequest(
  call: ClineCall,
  bound: (details: Record<string, unknown>) => Record<string, unknown>
): ApprovalRequest {
  const [name, input] = clineTool(call) ?? ["unknown", {}];
  const [action, summary] = describeClineTool(name, input);
  const roots = Array.isArray(call.workspaceRoots) ? call.workspaceRoots : [];
  const folder = typeof roots[0] === "string" ? roots[0] : undefined;
  const details = folder && !("folder" in input) ? { folder, ...input } : input;
  return { action, details: bound(details), summary };
}

/**
 * The answer for a call settled without asking: an allow for the tools that
 * only look, a deny for a call the hook cannot read, else `undefined`.
 */
export function clineBeforeAsking(
  call: ClineCall
): ["allow" | "deny", string] | undefined {
  const tool = clineTool(call);
  if (!tool) {
    return ["deny", "The hook could not read this call, so it was blocked."];
  }
  return CLINE_LOOK_ONLY.has(tool[0])
    ? ["allow", "A tool that only looks."]
    : undefined;
}

/**
 * The JSON Cline reads from a `PreToolUse` hook. A no stops the task, with
 * the reason Cline keeps as the task's last error.
 */
export function clineAnswer(permission: "allow" | "deny", reason: string) {
  return permission === "allow"
    ? { cancel: false }
    : { cancel: true, errorMessage: reason };
}
