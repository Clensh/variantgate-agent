/**
 * What differs for Qwen Code's `PreToolUse` hook.
 *
 * Qwen Code sends the same call Claude Code does (`tool_name`, `tool_input`,
 * `cwd`) and reads the same `hookSpecificOutput.permissionDecision`. What
 * differs is what happens when the hook fails: a hook that runs out of time
 * (60 seconds unless its `timeout` says otherwise), exits with any code but
 * 0 or 2, prints something that is not JSON or cannot be started at all lets
 * the call run, also with `--yolo`. And whatever the hook's `timeout` says,
 * Qwen Code 0.28 gives up on its answer after 60 seconds and runs the call:
 * the hook's request travels over an internal message bus whose request
 * times out then. A hook's "allow" does not skip Qwen
 * Code's own permissions, and its "ask" is a no in a `qwen -p` run, so this
 * hook answers allow or deny, always before the timeout.
 *
 * Built-in tools have plain names such as `run_shell_command`. An MCP tool
 * arrives as `mcp__<server>__<tool>`; a name with characters other than
 * letters, digits, `_` and `-` has them made `_` and gets a short hash
 * (`my.shop` and `refund_order` arrive as `mcp__my_shop__refund_order_1jzbn48`),
 * which then stays in the action. A server name that itself holds `__` is
 * split at its first one, as in the Claude Code hook.
 */

import { mcpAction, namedAction } from "./mcp-action.js";

/**
 * How long the Qwen Code hook waits for a person by default: inside the 60
 * seconds Qwen Code waits for any hook's answer, with room for the grace and
 * the withdrawal after it. `VARIANTGATE_QWEN_HOOK_WAIT` lowers it, never
 * past {@link QWEN_MAX_WAIT_SECONDS}.
 */
export const QWEN_HOOK_WAIT_SECONDS = 30;

/**
 * The longest wait, whatever `VARIANTGATE_QWEN_HOOK_WAIT` says. Starting
 * up, reading the call (5 s at most), the grace (5 s) and two tries at
 * withdrawing (3 s each) come on top, and all of it must end before Qwen
 * Code's 60 seconds are up, after which it runs the call.
 */
export const QWEN_MAX_WAIT_SECONDS = 35;

/**
 * Qwen Code's tools that only look, or only manage its own session: the hook
 * `variantgate setup qwen-code` writes is not run for them. A subagent's own tool
 * calls reach the hook too, so starting one (`agent`) is not asked about.
 * Every other tool, including any added later and every MCP tool, waits for
 * a yes.
 */
export const LOOK_ONLY_TOOLS = [
  "read_file",
  "zoom_image",
  "grep_search",
  "glob",
  "list_directory",
  "lsp",
  "todo_write",
  "search_memory",
  "ask_user_question",
  "enter_plan_mode",
  "exit_plan_mode",
  "agent",
  "list_agents",
  "task_list",
  "tool_search",
  "structured_output",
  "get_goal",
  "display_image",
] as const;

/**
 * The hook's `matcher`. Qwen Code compiles a matcher that starts with `^`
 * exactly as written, so this one is anchored at both ends itself.
 */
export const QWEN_MATCHER = `^(?!(?:${LOOK_ONLY_TOOLS.join("|")})$).*$`;

type Describe = (text: (field: string) => string) => string;

const QWEN_TOOLS = new Map<string, [string, Describe]>([
  [
    "run_shell_command",
    ["shell.run", (t) => `Run the command: ${t("command")}`],
  ],
  ["write_file", ["file.write", (t) => `Write the file ${t("file_path")}`]],
  ["edit", ["file.edit", (t) => `Edit the file ${t("file_path")}`]],
  [
    "notebook_edit",
    ["file.edit", (t) => `Edit the notebook ${t("notebook_path")}`],
  ],
  ["web_fetch", ["web.fetch", (t) => `Fetch ${t("url")}`]],
  ["web_search", ["web.search", (t) => `Search the web for: ${t("query")}`]],
]);

/**
 * The action and summary for one of Qwen Code's tools. The action names are
 * the ones the Claude Code hook uses, so one set of rules covers both.
 */
export function describeQwenTool(
  name: string,
  text: (field: string) => string
): [string, string] {
  const known = QWEN_TOOLS.get(name);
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
