/**
 * What differs for Cursor's `beforeShellExecution` and `beforeMCPExecution`
 * hooks.
 *
 * Cursor sends the command (or the MCP tool and its server) rather than a
 * tool call, and reads a flat `{ permission, user_message, agent_message }`.
 * It gives a hook 60 seconds unless the hook's `timeout` says otherwise, and
 * a hook that crashes or times out lets the call run unless the hook has
 * `failClosed: true`. Its CLI ignores a hook's "ask" when run with `--force`,
 * and for MCP tools reads only "deny", so this hook never asks: every answer
 * is an explicit allow or deny.
 */

import { fingerprint, mcpAction } from "./mcp-action.js";

/**
 * How long the Cursor hook waits for a person by default: well inside
 * Cursor's default hook timeout of 60 seconds. `VARIANTGATE_CURSOR_HOOK_WAIT`
 * changes it; `variantgate setup cursor` writes a longer timeout and wait.
 */
export const CURSOR_HOOK_WAIT_SECONDS = 40;

const TRAILING_SLASHES = /\/+$/u;
const SHELL_EVENT = "beforeShellExecution";
const MCP_EVENT = "beforeMCPExecution";

/** The VariantGate MCP server's own tools, which only ask and report. */
const APPROVAL_TOOLS = new Set([
  "request_approval",
  "check_approval",
  "withdraw_request",
  "report_outcome",
]);

/** What Cursor sends its hook on stdin. */
export interface CursorCall {
  command?: unknown;
  cwd?: unknown;
  hook_event_name?: unknown;
  mcp_server_name?: unknown;
  mcp_server_url?: unknown;
  tool_input?: unknown;
  tool_name?: unknown;
  url?: unknown;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** The MCP tool's arguments: Cursor sends them as a JSON string. */
function argumentsOf(input: unknown): Record<string, unknown> {
  if (typeof input === "object" && input !== null && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  try {
    const parsed: unknown = JSON.parse(text(input));
    if (typeof parsed === "object" && parsed !== null) {
      return Array.isArray(parsed)
        ? { arguments: parsed }
        : (parsed as Record<string, unknown>);
    }
  } catch {
    // Shown as it came, below.
  }
  return { arguments: text(input) };
}

/**
 * The server's name in mcp.json. Without one, a fingerprint of its address
 * or launch command, which tells servers apart without sending either (they
 * can hold a password or token).
 */
function serverName(call: CursorCall): string {
  const name = text(call.mcp_server_name);
  if (name) {
    return name;
  }
  const address =
    text(call.mcp_server_url) || text(call.url) || text(call.command);
  return address ? `unnamed-${fingerprint(address)}` : "unnamed";
}

/** The request a Cursor call stands for, before it is cut to size. */
export interface CursorRequest {
  action: string;
  details: Record<string, unknown>;
  summary: string;
}

/**
 * The request for a shell command or MCP call, or `undefined` for another
 * event (such as preToolUse), which is read as an ordinary tool call. Only
 * the command, its folder and the tool's arguments are sent, never the rest
 * of what Cursor passes (such as the user's email).
 */
export function describeCursorCall(
  call: CursorCall
): CursorRequest | undefined {
  const event = call.hook_event_name;
  if (event === SHELL_EVENT) {
    const command = text(call.command);
    const cwd = text(call.cwd);
    return {
      action: "shell.run",
      details: cwd ? { command, cwd } : { command },
      summary: `Run the command: ${command}`,
    };
  }
  if (event === MCP_EVENT) {
    const tool = text(call.tool_name) || "unknown";
    const server = serverName(call);
    return {
      action: mcpAction(server, tool),
      details: argumentsOf(call.tool_input),
      summary: `Use ${tool} from the ${server} MCP server`,
    };
  }
  return undefined;
}

/**
 * Whether the hook can tell what this call is: a shell command, an MCP call,
 * or another event's named tool.
 */
export function readsAs(call: CursorCall): boolean {
  const event = call.hook_event_name;
  if (event === SHELL_EVENT) {
    return typeof call.command === "string" && call.command.trim() !== "";
  }
  if (event === MCP_EVENT) {
    return typeof call.tool_name === "string" && call.tool_name !== "";
  }
  return typeof call.tool_name === "string" && call.tool_name !== "";
}

/**
 * Whether this is a call to the VariantGate MCP server this hook asks
 * through: asking about asking would never end. Cursor's own record of the
 * server's address is compared, never a name the model or a config chose.
 */
export function asksThroughUs(call: CursorCall, apiUrl: string): boolean {
  if (call.hook_event_name !== MCP_EVENT) {
    return false;
  }
  const url = text(call.mcp_server_url) || text(call.url);
  return (
    url.replace(TRAILING_SLASHES, "") ===
      `${apiUrl.replace(TRAILING_SLASHES, "")}/mcp` &&
    APPROVAL_TOOLS.has(text(call.tool_name))
  );
}

/** The JSON Cursor reads from a permission hook. */
export function cursorAnswer(permission: "allow" | "deny", reason: string) {
  return permission === "allow"
    ? { permission, user_message: reason }
    : { agent_message: reason, permission, user_message: reason };
}
