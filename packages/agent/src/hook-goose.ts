/**
 * What differs for goose's `PreToolUse` hook.
 *
 * goose loads hooks from Open Plugins on disk (`~/.agents/plugins/<name>/`
 * or `goose plugin install <git url>`) and sends `tool_name`, `tool_input`,
 * `working_dir` and `session_id`. Checked with goose 1.63.0 (`goose run`
 * against a scripted model): `{"decision":"block","reason":…}` on stdout
 * blocks the call and tells the model why; exit 0 with nothing printed lets
 * it run, also under `GOOSE_MODE=auto`. A hook that cannot start, times out
 * or prints anything else lets the call run unless the action says
 * `on_failure: "block"`, which the VariantGate plugin always does.
 *
 * goose's matcher is a Rust regular expression, which has no lookahead, so
 * the plugin runs the hook for every tool and the tools that only look are
 * let through here (`hook-early.ts`).
 */

import type { Permission } from "./hook-answer.js";
import type { ToolCall } from "./hook-request.js";
import { mcpAction, namedAction } from "./mcp-action.js";

/**
 * How long the goose hook waits for a person by default: inside the 150
 * second `timeout` the plugin's hooks.json gives it, with room to read the
 * call and withdraw an unanswered request.
 */
export const GOOSE_HOOK_WAIT_SECONDS = 120;

/**
 * The longest wait, whatever `VARIANTGATE_GOOSE_HOOK_WAIT` says: reading the
 * call (5 s), the grace (5 s) and withdrawing (2 x 3 s) still fit inside the
 * plugin's 150 second timeout.
 */
export const GOOSE_MAX_WAIT_SECONDS = 130;

/**
 * goose's tools that only read, list or load instructions. Every other tool,
 * including any added later, a subagent (`delegate`), turning an extension
 * on and every extension tool, waits for a yes.
 */
export const GOOSE_LOOK_ONLY: ReadonlySet<string> = new Set([
  "tree",
  "analyze",
  "load",
  "load_skill",
  "apps__list_apps",
  "extensionmanager__list_resources",
  "extensionmanager__read_resource",
  "extensionmanager__search_available_extensions",
]);

/** A web address, which `read_image` fetches. */
const WEB_ADDRESS = /^https?:/iu;

/**
 * Whether the call only looks: one of the tools above, or `read_image` on a
 * local file. An image fetched from the web can carry data out in its
 * address, so that one waits for a yes.
 */
export function gooseOnlyLooks(
  name: string,
  input: Record<string, unknown>
): boolean {
  if (name === "read_image") {
    return !WEB_ADDRESS.test(String(input.source ?? "").trim());
  }
  return GOOSE_LOOK_ONLY.has(name);
}

type Describe = (text: (field: string) => string) => string;

const GOOSE_TOOLS = new Map<string, [string, Describe]>([
  ["shell", ["shell.run", (t) => `Run the command: ${t("command")}`]],
  ["write", ["file.write", (t) => `Write the file ${t("path")}`]],
  ["edit", ["file.edit", (t) => `Edit the file ${t("path")}`]],
  ["read_image", ["web.fetch", (t) => `Fetch ${t("source")}`]],
  [
    "delegate",
    [
      "tool.delegate",
      (t) => `Hand a task to a subagent: ${t("instructions") || t("source")}`,
    ],
  ],
]);

const EXTENSION_JOIN = "__";

/**
 * The action and summary for one of goose's tools. The action names are the
 * ones the Claude Code hook uses, so one set of rules covers both. An
 * extension's tool arrives as `<extension>__<tool>`.
 */
export function describeGooseTool(
  name: string,
  text: (field: string) => string
): [string, string] {
  const known = GOOSE_TOOLS.get(name);
  if (known) {
    const [action, describe] = known;
    return [action, describe(text)];
  }
  const parts = name.split(EXTENSION_JOIN);
  const [extension = "", tool = ""] = parts;
  // Only one clear `__` says where the extension's name ends; otherwise the
  // whole name is the action, so no rule for one extension covers another.
  const clear =
    parts.length === 2 &&
    extension !== "" &&
    tool !== "" &&
    !extension.endsWith("_") &&
    !tool.startsWith("_");
  if (clear) {
    return [
      mcpAction(extension, tool),
      `Use ${tool} from the ${extension} extension`,
    ];
  }
  return [namedAction("tool", name), `Use the ${name} tool`];
}

/**
 * What goose reads back: nothing on a yes, so the call runs, and a block
 * with the reason otherwise.
 */
export function gooseAnswer(permission: "allow" | "deny", reason: string) {
  return permission === "allow" ? null : { decision: "block", reason };
}

/**
 * goose's answer before anyone is asked: a block for a call that names no
 * tool, nothing (a yes) for a tool that only looks, `undefined` to ask.
 */
export function gooseBeforeAsking(
  call: ToolCall
): [Permission, string] | null | undefined {
  const name = typeof call.tool_name === "string" ? call.tool_name.trim() : "";
  if (name === "") {
    return ["deny", "The hook could not read this call, so it was blocked."];
  }
  const input = call.tool_input;
  const record =
    typeof input === "object" && input !== null && !Array.isArray(input)
      ? input
      : {};
  return gooseOnlyLooks(name, record) ? null : undefined;
}
