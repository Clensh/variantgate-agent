/**
 * What differs for Crush's `PreToolUse` hook.
 *
 * Crush (charmbracelet/crush) sends the call Claude Code does (`tool_name`,
 * `tool_input`, `cwd`, `session_id`). Checked with Crush 1.0.0 (`crush run`
 * against a scripted model): `{"decision":"deny","reason":…}` blocks the
 * call and the model gets the reason, also under `--yolo` and `-yy`. A hook
 * that runs out of time, exits with any other code or cannot start lets the
 * call run, so this hook answers well inside the timeout `variantgate setup
 * crush` writes, and the command setup writes blocks the call itself when
 * Node.js is missing. A hook's allow skips Crush's own permission prompt, so
 * on a yes this hook prints nothing and Crush's own permissions still apply.
 *
 * Crush's matcher is a Go regular expression, which has no lookahead, so the
 * setup command lets the tools that only look through in the shell before
 * Node.js starts, and this hook lets them through again (`hook-early.ts`).
 * An MCP tool arrives as `mcp__<server>__<tool>`.
 */

import type { Permission } from "./hook-answer.js";
import type { ToolCall } from "./hook-request.js";
import { mcpAction, namedAction } from "./mcp-action.js";

/**
 * How long the Crush hook waits for a person by default: inside the 150
 * second timeout `variantgate setup crush` writes, with room to start
 * through npx, read the call and withdraw an unanswered request.
 */
export const CRUSH_HOOK_WAIT_SECONDS = 100;

/**
 * The longest wait, whatever `VARIANTGATE_CRUSH_HOOK_WAIT` says: reading the
 * call (5 s), the grace (5 s), withdrawing (2 x 3 s) and starting through
 * npx still fit inside the 150 second timeout.
 */
export const CRUSH_MAX_WAIT_SECONDS = 110;

/**
 * Crush's tools that only read, list or plan. Every other tool, including
 * any added later, a subagent (`agent`, `agentic_fetch`), a search on
 * Sourcegraph, a rename through the language server and every MCP tool,
 * waits for a yes.
 */
export const CRUSH_LOOK_ONLY = [
  "view",
  "ls",
  "glob",
  "grep",
  "todos",
  "job_list",
  "job_output",
  "crush_info",
  "crush_logs",
  "lsp_call_hierarchy",
  "lsp_definition",
  "lsp_diagnostics",
  "lsp_references",
  "lsp_symbols",
  "lsp_restart",
] as const;

const LOOK_ONLY: ReadonlySet<string> = new Set(CRUSH_LOOK_ONLY);

type Describe = (text: (field: string) => string) => string;

/** Crush runs a subagent's own tool calls without any hook. */
const UNCHECKED = "its own tool calls are not checked";

const CRUSH_TOOLS = new Map<string, [string, Describe]>([
  ["bash", ["shell.run", (t) => `Run the command: ${t("command")}`]],
  ["write", ["file.write", (t) => `Write the file ${t("file_path")}`]],
  ["edit", ["file.edit", (t) => `Edit the file ${t("file_path")}`]],
  ["multiedit", ["file.edit", (t) => `Edit the file ${t("file_path")}`]],
  [
    "lsp_rename",
    ["file.edit", (t) => `Rename ${t("symbol")} to ${t("new_name")}`],
  ],
  [
    "lsp_replace_symbol",
    ["file.edit", (t) => `Change ${t("symbol")} in ${t("file_path")}`],
  ],
  ["fetch", ["web.fetch", (t) => `Fetch ${t("url")}`]],
  [
    "download",
    ["web.fetch", (t) => `Download ${t("url")} to ${t("file_path")}`],
  ],
  [
    "agentic_fetch",
    [
      "web.fetch",
      (t) => `Let a subagent (${UNCHECKED}) fetch: ${t("url") || t("prompt")}`,
    ],
  ],
  [
    "sourcegraph",
    ["web.search", (t) => `Search Sourcegraph for: ${t("query")}`],
  ],
  [
    "agent",
    [
      "tool.delegate",
      (t) => `Hand a task to a subagent (${UNCHECKED}): ${t("prompt")}`,
    ],
  ],
  [
    "job_kill",
    ["shell.run", (t) => `Stop the background job ${t("shell_id")}`],
  ],
]);

const MCP_PREFIX = "mcp__";
const MCP_JOIN = "__";

/**
 * The action and summary for one of Crush's tools. The action names are the
 * ones the Claude Code hook uses, so one set of rules covers both.
 */
export function describeCrushTool(
  name: string,
  text: (field: string) => string
): [string, string] {
  const known = CRUSH_TOOLS.get(name);
  if (known) {
    const [action, describe] = known;
    return [action, describe(text)];
  }
  if (name.startsWith(MCP_PREFIX)) {
    const parts = name.slice(MCP_PREFIX.length).split(MCP_JOIN);
    const [server = "", tool = ""] = parts;
    // Crush ends a name it had to clean with `__` and a hash, so only one
    // clear `__` says where the server's name ends; otherwise the whole name
    // is the action, so no rule for one server covers another's tools.
    const clear =
      parts.length === 2 &&
      server !== "" &&
      tool !== "" &&
      !server.endsWith("_") &&
      !tool.startsWith("_");
    if (clear) {
      return [
        mcpAction(server, tool),
        `Use ${tool} from the ${server} MCP server`,
      ];
    }
    return [namedAction("mcp", name), `Use the MCP tool ${name}`];
  }
  return [namedAction("tool", name), `Use the ${name} tool`];
}

/**
 * What Crush reads back: nothing on a yes, so its own permissions still
 * apply, and a deny with the reason otherwise.
 */
export function crushAnswer(permission: "allow" | "deny", reason: string) {
  return permission === "allow" ? null : { decision: "deny", reason };
}

/**
 * Crush's answer before anyone is asked: a block for a call that names no
 * tool, nothing (a yes) for a tool that only looks, `undefined` to ask.
 */
export function crushBeforeAsking(
  call: ToolCall
): [Permission, string] | null | undefined {
  const name = typeof call.tool_name === "string" ? call.tool_name.trim() : "";
  if (name === "") {
    return ["deny", "The hook could not read this call, so it was blocked."];
  }
  return LOOK_ONLY.has(name) ? null : undefined;
}
