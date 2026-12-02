/**
 * What differs for Gemini CLI's `BeforeTool` hook.
 *
 * Gemini CLI runs the tool when a hook times out or exits with an error, and
 * a hook's "ask" waits for a terminal that a headless run does not have. So
 * this hook always prints an explicit allow or deny, and gives up in time to
 * print it before Gemini CLI's own hook timeout (60 seconds unless the hook's
 * `timeout` says otherwise).
 */

import { mcpAction } from "./mcp-action.js";

/**
 * How long the Gemini CLI hook waits for a person by default: well inside
 * Gemini CLI's default hook timeout of 60 seconds, with room for the last
 * check to come back. `VARIANTGATE_GEMINI_HOOK_WAIT` changes it.
 */
export const GEMINI_HOOK_WAIT_SECONDS = 40;

/** What Gemini CLI says about a tool that comes from an MCP server. */
export interface McpContext {
  server_name?: string;
  tool_name?: string;
}

/** The JSON Gemini CLI reads from a `BeforeTool` hook. */
export function geminiAnswer(permission: "allow" | "deny", reason: string) {
  return permission === "allow"
    ? { decision: permission, systemMessage: reason }
    : { decision: permission, reason };
}

/**
 * The action and summary for one of Gemini CLI's tools. The action names are
 * the ones the Claude Code hook uses, so one set of rules covers both.
 */
export function describeGeminiTool(
  name: string,
  text: (field: string) => string,
  mcp: McpContext | undefined
): [string, string] {
  // Gemini CLI joins server and tool with single underscores, which either
  // may hold too, so only its own record of the two can be trusted. It comes
  // first: an MCP tool may share a name with a built-in one.
  const server = mcp?.server_name;
  const tool = mcp?.tool_name;
  if (server && tool) {
    return [
      mcpAction(server, tool),
      `Use ${tool} from the ${server} MCP server`,
    ];
  }
  const known = GEMINI_TOOLS.get(name);
  if (known) {
    const [action, describe] = known;
    return [action, describe(text)];
  }
  return [`tool.${name.toLowerCase()}`, `Use the ${name} tool`];
}

type Describe = (text: (field: string) => string) => string;

const GEMINI_TOOLS = new Map<string, [string, Describe]>([
  [
    "run_shell_command",
    ["shell.run", (t) => `Run the command: ${t("command")}`],
  ],
  ["write_file", ["file.write", (t) => `Write the file ${t("file_path")}`]],
  ["replace", ["file.edit", (t) => `Edit the file ${t("file_path")}`]],
  ["web_fetch", ["web.fetch", (t) => `Fetch: ${t("prompt")}`]],
  [
    "google_web_search",
    ["web.search", (t) => `Search the web for: ${t("query")}`],
  ],
]);
