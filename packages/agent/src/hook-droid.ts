/**
 * What differs for Factory Droid's `PreToolUse` hook.
 *
 * Droid sends the call Claude Code does (`tool_name`, `tool_input`, `cwd`)
 * and reads the same `hookSpecificOutput.permissionDecision`. Checked with
 * Droid 1.17.2 (`droid exec` against a scripted model): a hook that runs out
 * of time, exits with any code but 0 or 2, or prints something that is not
 * JSON lets the call run, so this hook always answers before its timeout. A
 * deny, or exit 2, blocks the call and the model gets the reason. A hook's
 * allow skips Droid's own autonomy check (`--auto low` refused a high-risk
 * command, and ran it once a hook said allow), so on a yes this hook prints
 * nothing and Droid's own permissions still apply. Droid ignores a hook's
 * `env` field, so the wait is the hook's own default unless the variable is
 * set in the environment Droid starts in.
 *
 * Built-in tools have names such as `Execute` and `Create`. An MCP tool
 * arrives as `<server>___<tool>`, three underscores, with the server's name
 * as Droid saved it (`droid mcp add my.shop` saves it as `my-shop`).
 */

import { mcpAction, namedAction } from "./mcp-action.js";

/**
 * How long the Droid hook waits for a person by default: inside the 150
 * second timeout `variantgate setup droid` writes, with room to start
 * through npx, read the call, and withdraw an unanswered request.
 */
export const DROID_HOOK_WAIT_SECONDS = 100;

/**
 * The longest wait, whatever `VARIANTGATE_DROID_HOOK_WAIT` says: reading the
 * call (5 s), the grace (5 s), withdrawing (2 x 3 s) and starting through
 * npx still fit inside the 150 second timeout.
 */
export const DROID_MAX_WAIT_SECONDS = 110;

/**
 * Droid's tools that only look, plan or list: the hook setup writes is not
 * run for them. Every other tool, including any added later, a subagent
 * (`Task`) and every MCP tool, waits for a yes.
 */
export const DROID_LOOK_ONLY = [
  "Read",
  "LS",
  "Grep",
  "Glob",
  "ToolSearch",
  "TaskOutput",
  "TodoWrite",
  "ExitSpecMode",
  "ListAutomations",
  "ListAutomationTemplates",
  "ReadAutomation",
  "computer_list",
  "computer_service_accounts_list",
  "loop_list",
] as const;

/** The hook's `matcher`: every tool but those, matched against the whole name. */
export const DROID_MATCHER = `^(?!(?:${DROID_LOOK_ONLY.join("|")})$).*$`;

type Describe = (text: (field: string) => string) => string;

const DROID_TOOLS = new Map<string, [string, Describe]>([
  ["Execute", ["shell.run", (t) => `Run the command: ${t("command")}`]],
  ["Create", ["file.write", (t) => `Write the file ${t("file_path")}`]],
  ["Edit", ["file.edit", (t) => `Edit the file ${t("file_path")}`]],
  ["FetchUrl", ["web.fetch", (t) => `Fetch ${t("url")}`]],
  ["WebSearch", ["web.search", (t) => `Search the web for: ${t("query")}`]],
]);

const MCP_JOIN = "___";

/**
 * The action and summary for one of Droid's tools. The action names are the
 * ones the Claude Code hook uses, so one set of rules covers both.
 */
export function describeDroidTool(
  name: string,
  text: (field: string) => string
): [string, string] {
  const known = DROID_TOOLS.get(name);
  if (known) {
    const [action, describe] = known;
    return [action, describe(text)];
  }
  const parts = name.split(MCP_JOIN);
  const [server = "", tool = ""] = parts;
  // Only one clear `___` says where the server ends; for `shop____refund`
  // or `a___b___c` the whole name is the action, so no rule for one server
  // can match another's tools.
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
  if (name.includes(MCP_JOIN)) {
    return [namedAction("mcp", name), `Use the MCP tool ${name}`];
  }
  return [namedAction("tool", name), `Use the ${name} tool`];
}

/**
 * What Droid reads back: nothing on a yes, so its own permissions still
 * apply, and Claude Code's deny otherwise.
 */
export function droidAnswer(permission: "allow" | "deny", reason: string) {
  return permission === "allow"
    ? null
    : {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: permission,
          permissionDecisionReason: reason,
        },
      };
}
