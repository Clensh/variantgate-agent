/**
 * What differs for Pi (earendil-works/pi), which runs every tool call
 * without asking anyone: its docs say it "does not ask for approval before
 * every tool call". `variantgate setup pi` writes an extension
 * (`setup-pi.ts`) whose `tool_call` handler runs `variantgate hook pi` for
 * every tool that does more than look. It sends the call in Claude Code's
 * shape (`tool_name`, `tool_input`, `cwd`, `session_id`) and reads
 * `{ decision, reason }` back, like the OpenCode plugin.
 *
 * Checked with Pi 1.10.0 (`pi -p` against a scripted model): a handler's
 * `{ block: true, reason }` stops the call and the model gets the reason;
 * a handler that throws blocks the call too. Pi gives a handler no time
 * limit. Calls a tool makes through `ctx.executeTool`, such as codemode's,
 * pass through the same handler.
 */

import type { ToolCall } from "./hook-request.js";
import { mcpAction, namedAction } from "./mcp-action.js";

/**
 * How long the Pi hook waits for a person by default. Pi gives an
 * extension's handler no time limit; `VARIANTGATE_PI_HOOK_WAIT` changes it,
 * in the extension and the hook alike.
 */
export const PI_HOOK_WAIT_SECONDS = 120;

/**
 * Pi's tools that only read, search, list or load other tools' names: the
 * extension lets them go ahead without asking. Every other tool, including
 * any added later, codemode, every extension tool and every MCP tool, waits
 * for a yes.
 */
export const PI_LOOK_ONLY = [
  "read",
  "grep",
  "find",
  "ls",
  "tool_search",
] as const;

const LOOK_ONLY: ReadonlySet<string> = new Set(PI_LOOK_ONLY);

type Describe = (text: (field: string) => string) => string;

const PI_TOOLS = new Map<string, [string, Describe]>([
  ["bash", ["shell.run", (t) => `Run the command: ${t("command")}`]],
  ["powershell", ["shell.run", (t) => `Run the command: ${t("command")}`]],
  ["write", ["file.write", (t) => `Write the file ${t("path")}`]],
  ["edit", ["file.edit", (t) => `Edit the file ${t("path")}`]],
  [
    "codemode",
    ["tool.codemode", () => "Run a script that calls Pi's other tools"],
  ],
]);

/**
 * The action and summary for one of Pi's tools. The action names are the
 * ones the Claude Code hook uses, so one set of rules covers both.
 */
export function describePiTool(
  name: string,
  text: (field: string) => string
): [string, string] {
  const known = PI_TOOLS.get(name);
  if (known) {
    const [action, describe] = known;
    return [action, describe(text)];
  }
  // A tool's own name may hold `__` too: keep all of it, so two tools never
  // share an action and a rule for one never covers the other.
  const [prefix, server, ...rest] = name.split("__");
  const tool = rest.join("__");
  if (prefix === "mcp" && server && tool) {
    return [
      mcpAction(server, tool),
      `Use ${tool} from the ${server} MCP server`,
    ];
  }
  return [namedAction("tool", name), `Use the ${name} tool`];
}

/**
 * Pi's answer before anyone is asked: a block for a call that names no
 * tool, an allow for a tool that only looks, `undefined` to ask.
 */
export function piBeforeAsking(
  call: ToolCall
): ["allow" | "deny", string] | undefined {
  const name = typeof call.tool_name === "string" ? call.tool_name.trim() : "";
  if (name === "") {
    return ["deny", "The hook could not read this call, so it was blocked."];
  }
  return LOOK_ONLY.has(name) ? ["allow", "A tool that only looks."] : undefined;
}
