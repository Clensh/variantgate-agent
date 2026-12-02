/**
 * What differs for OpenCode, which has no hook commands: its plugins run
 * inside it. `variantgate setup opencode` writes a small plugin
 * (`setup-opencode.ts`) whose `tool.execute.before` runs
 * `variantgate hook opencode` for every tool call, sends it
 * `{ opencode: { tool, args, directory, mcpServers } }` on stdin and reads
 * `{ decision, reason }` back. A plugin that throws there blocks the call,
 * and the model gets the error as the tool's result; the plugin throws on
 * anything but an allow, so a hook that cannot start, fails or prints
 * something else blocks the call too. OpenCode puts no time limit on a
 * plugin, so the hook can wait longer than for the other agents.
 *
 * OpenCode names an MCP tool `<server>_<tool>`, with characters other than
 * letters, digits, `_` and `-` made `_`, so the name alone cannot say where
 * the server ends. The plugin sends the names of the MCP servers OpenCode is
 * configured with. A name only one server's name fits is split there; when
 * several fit (`aws` and `aws_admin` for `aws_admin_list`), the whole name
 * is the action, `mcp.aws_admin_list`, so no rule for one server's tools can
 * match the other's. A name no server matches is a tool of OpenCode's own or a plugin's:
 * `tool.<name>`. When the plugin could not read the config, it sends `null`,
 * and a tool that is not one of OpenCode's own is blocked rather than asked
 * about under a name a rule might mistake.
 */

import { mcpAction, namedAction } from "./mcp-action.js";
import type { ApprovalRequest } from "./types.js";

/**
 * How long the OpenCode hook waits for a person by default. OpenCode waits
 * for a plugin as long as it takes, so this is only how long a call may sit
 * in the inbox. `VARIANTGATE_OPENCODE_HOOK_WAIT` changes it, in the plugin
 * and the hook alike.
 */
export const OPENCODE_HOOK_WAIT_SECONDS = 300;

/**
 * The longest wait the plugin and the hook keep to, whatever the variable
 * says: a day, well inside the request's longest life and the longest timer
 * Node keeps.
 */
export const OPENCODE_MAX_WAIT_SECONDS = 86_400;

/**
 * OpenCode's tools that only look, plan or talk to the person: the plugin
 * lets them go ahead without asking. `task` starts a subagent, whose own
 * tool calls each pass through the plugin. `skill` asks, since a skill may
 * bring more than instructions. Every other tool, including any
 * added later, every plugin tool and every MCP tool, waits for a yes.
 */
export const OPENCODE_LOOK_ONLY = [
  "read",
  "glob",
  "grep",
  "list",
  "lsp",
  "todoread",
  "todowrite",
  "question",
  "task",
  "invalid",
] as const;

const LOOK_ONLY: ReadonlySet<string> = new Set(OPENCODE_LOOK_ONLY);

/** What the plugin sends the hook on stdin, under `opencode`. */
export interface OpencodeCall {
  opencode?: unknown;
}

interface Read {
  args: Record<string, unknown>;
  directory?: string;
  /** The configured MCP servers, or `null` if the plugin could not read them. */
  servers: string[] | null;
  tool: string;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** The call as the plugin sent it, or `undefined` if it cannot be read. */
export function opencodeCall(call: OpencodeCall): Read | undefined {
  const sent = record(call.opencode);
  const tool = sent?.tool;
  if (typeof tool !== "string" || tool.trim() === "") {
    return undefined;
  }
  const args = record(sent?.args) ?? {};
  const listed = sent?.mcpServers;
  const servers = Array.isArray(listed)
    ? listed.filter(
        (name): name is string => typeof name === "string" && name !== ""
      )
    : null;
  const directory =
    typeof sent?.directory === "string" ? sent.directory : undefined;
  return { args, directory, servers, tool };
}

const KEPT = /^[a-zA-Z0-9_-]$/u;

/**
 * A server's name as OpenCode puts it in front of its tools' names. OpenCode
 * replaces each UTF-16 unit, so a character such as an emoji becomes two.
 */
export function sanitized(name: string): string {
  return name
    .split("")
    .map((unit) => (KEPT.test(unit) ? unit : "_"))
    .join("");
}

/**
 * The configured server a tool's name belongs to and the tool's own name,
 * `"several"` when more than one server's name fits (`aws` and `aws_admin`
 * both fit `aws_admin_list`), or `undefined` when none does.
 */
export function serverOf(
  tool: string,
  servers: string[]
): [string, string] | "several" | undefined {
  const fits = servers.filter((name) => tool.startsWith(`${sanitized(name)}_`));
  const [only] = fits;
  if (only === undefined) {
    return undefined;
  }
  return fits.length > 1
    ? "several"
    : [only, tool.slice(sanitized(only).length + 1)];
}

function text(args: Record<string, unknown>, key: string): string {
  return typeof args[key] === "string" ? args[key] : "";
}

/** OpenCode's own tools that the hook asks about by their own action. */
const OWN_TOOLS = new Set([
  "bash",
  "webfetch",
  "websearch",
  "codesearch",
  "skill",
]);

const FILE_TOOLS: Record<string, [string, string]> = {
  apply_patch: ["file.edit", "Apply a patch to the files"],
  edit: ["file.edit", "Edit the file"],
  multiedit: ["file.edit", "Edit the file"],
  patch: ["file.edit", "Apply a patch to the files"],
  write: ["file.write", "Write or create the file"],
};

/** Whether `tool` is the name of one of OpenCode's own tools. */
function ownName(tool: string): boolean {
  return OWN_TOOLS.has(tool) || Object.hasOwn(FILE_TOOLS, tool);
}

/**
 * Whether `tool` is surely one of OpenCode's own: its name is theirs, and no
 * MCP server's name could make it (`apply` and `patch` make `apply_patch`).
 */
function surelyOwn(tool: string, servers: string[] | null): boolean {
  if (!ownName(tool)) {
    return false;
  }
  return servers === null
    ? !tool.includes("_")
    : serverOf(tool, servers) === undefined;
}

/**
 * Whether an MCP tool could carry this name: always when the servers are
 * unknown and the name has an underscore, else when a server's name fits.
 */
function couldBeMcp(tool: string, servers: string[] | null): boolean {
  if (servers === null) {
    return tool.includes("_");
  }
  return serverOf(tool, servers) !== undefined;
}

/** The action and summary for one of OpenCode's tools. */
export function describeOpencodeTool(
  tool: string,
  args: Record<string, unknown>,
  servers: string[] | null
): [string, string] {
  if (ownName(tool) && !surelyOwn(tool, servers)) {
    // An MCP tool could carry this name too: no rule for either may match.
    return [namedAction("mcp", tool), `Use the tool ${tool}`];
  }
  if (tool === "bash") {
    const command = text(args, "command");
    return [
      "shell.run",
      command
        ? `Run the command: ${command}`
        : "Run a command the hook could not read",
    ];
  }
  const file = Object.hasOwn(FILE_TOOLS, tool) ? FILE_TOOLS[tool] : undefined;
  if (file) {
    const path = text(args, "filePath");
    return [file[0], path ? `${file[1]} ${path}` : file[1]];
  }
  if (tool === "webfetch") {
    const url = text(args, "url");
    return [
      "web.fetch",
      url ? `Fetch ${url}` : "Fetch an address the hook could not read",
    ];
  }
  if (tool === "websearch" || tool === "codesearch") {
    const query = text(args, "query");
    return [
      "web.search",
      query
        ? `Search the web for: ${query}`
        : "Search for something the hook could not read",
    ];
  }
  const mcp = serverOf(tool, servers ?? []);
  if (mcp === "several") {
    // The server cannot be told apart from the tool, so no rule written for
    // one server's tools may match: the whole name is the action.
    return [namedAction("mcp", tool), `Use the MCP tool ${tool}`];
  }
  if (mcp) {
    return [mcpAction(...mcp), `Use ${mcp[1]} from the ${mcp[0]} MCP server`];
  }
  return [namedAction("tool", tool), `Use the ${tool} tool`];
}

/** The approval request for an OpenCode tool call, with its folder. */
export function opencodeRequest(
  call: OpencodeCall,
  bound: (details: Record<string, unknown>) => Record<string, unknown>
): ApprovalRequest {
  const read = opencodeCall(call) ?? { args: {}, servers: [], tool: "unknown" };
  const [action, summary] = describeOpencodeTool(
    read.tool,
    read.args,
    read.servers
  );
  const { args, directory } = read;
  // OpenCode's own folder, under a name no argument has, so none hides it.
  let key = "folder";
  while (key in args) {
    key = `opencode_${key}`;
  }
  const details = directory ? { [key]: directory, ...args } : args;
  return { action, details: bound(details), summary };
}

/**
 * The answer for a call settled without asking: an allow for the tools that
 * only look, a deny for a call the hook cannot read, else `undefined`.
 */
export function opencodeBeforeAsking(
  call: OpencodeCall,
  lookOnly: ReadonlySet<string> = LOOK_ONLY,
  name = "OpenCode"
): ["allow" | "deny", string] | undefined {
  const read = opencodeCall(call);
  if (!read) {
    return ["deny", "The hook could not read this call, so it was blocked."];
  }
  if (lookOnly.has(read.tool) && !couldBeMcp(read.tool, read.servers)) {
    return ["allow", "A tool that only looks."];
  }
  if (read.servers === null && !surelyOwn(read.tool, null)) {
    return [
      "deny",
      `The plugin could not read ${name}'s MCP servers, so it cannot tell which server this tool belongs to. It was blocked; try again in half a minute.`,
    ];
  }
  return undefined;
}

/** What the plugin reads back: anything but an allow blocks the call. */
export function opencodeAnswer(permission: "allow" | "deny", reason: string) {
  return permission === "allow"
    ? { decision: "allow" }
    : { decision: "deny", reason };
}
