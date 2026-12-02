/**
 * What differs for GitHub Copilot CLI's `preToolUse` hook.
 *
 * Copilot sends `{ toolName, toolArgs, cwd }` and reads a flat
 * `{ permissionDecision, permissionDecisionReason }`. It gives a hook 30
 * seconds unless the hook's `timeoutSec` says otherwise. A hook that exits
 * with any code but 0 blocks the call, but one that runs out of time, or
 * prints something that is not JSON, lets the call go ahead. An "ask" shows
 * Copilot's own prompt in a session and is a no in `-p` and autopilot runs,
 * so this hook never asks. A hook's "allow" skips all of Copilot's own
 * permissions, its `--deny-tool` rules included, so the hook never sends
 * one either: an approved call gets no answer and goes through Copilot's
 * permissions as usual. The hook only ever adds a person's no, printed
 * before the timeout.
 *
 * An MCP tool reaches the hook as one name, the server's and the tool's
 * joined by a dash, with characters such as dots made dashes too
 * (`my-shop.eu` and `refund_order` arrive as `my-shop-eu-refund_order`).
 * The server cannot be told apart from the tool, so the whole name is the
 * action: `mcp.my-shop-eu-refund_order`. Copilot's built-in tools have no
 * dash in their names.
 */

import { escapePart, fingerprint } from "./mcp-action.js";

/**
 * How long the Copilot CLI hook waits for a person by default: inside
 * Copilot's default hook timeout of 30 seconds, with room for the grace and
 * the withdrawal after it. `VARIANTGATE_COPILOT_HOOK_WAIT` changes it; the
 * entry `variantgate setup copilot` writes sets it in its `env`, beside a
 * longer timeout, so change both there.
 */
export const COPILOT_HOOK_WAIT_SECONDS = 10;

/**
 * Copilot's tools that only look, or only manage its own session: the hook
 * `variantgate setup copilot` writes is not run for them. Every other tool,
 * including any added later and every MCP tool, waits for a yes.
 */
export const LOOK_ONLY_TOOLS = [
  "view",
  "grep",
  "glob",
  "rg",
  "read_bash",
  "list_bash",
  "stop_bash",
  "ask_user",
  "report_intent",
  "fetch_copilot_cli_documentation",
  "skill",
  "sql",
  "session_store_sql",
  "read_agent",
  "list_agents",
  "update_todo",
  "think",
] as const;

/** The hook's `matcher`: Copilot compiles it as `^(?:matcher)$`. */
export const COPILOT_MATCHER = `(?!(?:${LOOK_ONLY_TOOLS.join("|")})$).*`;

const MAX_ACTION = 200;

/** What Copilot sends its `preToolUse` hook on stdin. */
export interface CopilotCall {
  cwd?: unknown;
  toolArgs?: unknown;
  toolName?: unknown;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** The tool's arguments as an object, whatever shape they came in. */
export function copilotArgs(input: unknown): Record<string, unknown> {
  if (typeof input === "object" && input !== null && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  if (typeof input !== "string") {
    return input === undefined ? {} : { arguments: input };
  }
  try {
    const parsed: unknown = JSON.parse(input);
    if (typeof parsed === "object" && parsed !== null) {
      return Array.isArray(parsed)
        ? { arguments: parsed }
        : (parsed as Record<string, unknown>);
    }
  } catch {
    // Shown as it came, below.
  }
  return { arguments: input };
}

/**
 * `prefix` and the name, escaped, or a fingerprint of a name too long for
 * an action, so two long names never share one.
 */
function named(prefix: string, name: string): string {
  const action = `${prefix}.${escapePart(name)}`;
  return action.length > MAX_ACTION
    ? `${prefix}.long-${fingerprint(name)}`
    : action;
}

/** The action and summary for one of Copilot's tools. */
export function describeCopilotTool(
  name: string,
  args: Record<string, unknown>
): [string, string] {
  const field = (key: string) => text(args[key]);
  if (name === "bash" || name === "powershell") {
    return ["shell.run", `Run the command: ${field("command")}`];
  }
  if (name === "create") {
    return ["file.write", `Write the file ${field("path")}`];
  }
  if (name === "edit" || name === "str_replace_editor") {
    return ["file.edit", `Edit the file ${field("path")}`];
  }
  if (name === "apply_patch") {
    return ["file.edit", "Apply a patch to the files"];
  }
  if (name === "web_fetch") {
    return ["web.fetch", `Fetch ${field("url")}`];
  }
  if (name.includes("-")) {
    return [named("mcp", name), `Use the MCP tool ${name}`];
  }
  return [named("tool", name), `Use the ${name} tool`];
}

/** Whether the hook can tell which tool this is. */
export function readsAsCopilot(call: CopilotCall): boolean {
  return typeof call.toolName === "string" && call.toolName.trim() !== "";
}

/**
 * The JSON Copilot CLI reads from a `preToolUse` hook, or `null` for an
 * approved call, which is left to Copilot's own permissions.
 */
export function copilotAnswer(permission: "allow" | "deny", reason: string) {
  return permission === "allow"
    ? null
    : { permissionDecision: permission, permissionDecisionReason: reason };
}
