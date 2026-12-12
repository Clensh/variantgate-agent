/**
 * Tool calls each hook answers without asking anyone: calls to the approvals
 * service itself, calls it cannot read, tools that only look, and Claude
 * Code's own questions for the person at the terminal.
 */

import { editCheck, type Where } from "./claude-self-edit.js";
import { ampBeforeAsking } from "./hook-amp.js";
import { PERMISSION_REQUEST, type Permission } from "./hook-answer.js";
import { clineBeforeAsking } from "./hook-cline.js";
import { readsAsCopilot } from "./hook-copilot.js";
import { crushBeforeAsking } from "./hook-crush.js";
import { asksThroughUs, readsAs } from "./hook-cursor.js";
import { gooseBeforeAsking } from "./hook-goose.js";
import { kiloBeforeAsking } from "./hook-kilo.js";
import { opencodeBeforeAsking } from "./hook-opencode.js";
import { piBeforeAsking } from "./hook-pi.js";
import type { HookClient, ToolCall } from "./hook-request.js";

type Verdict = [Permission, string];

/** Tools whose permission request is a question for the person at the terminal. */
const TERMINAL_TOOLS = new Set(["AskUserQuestion", "ExitPlanMode"]);

/** Clients whose calls have early answers of their own. */
const OWN_EARLY: Partial<
  Record<HookClient, (call: ToolCall) => Verdict | null | undefined>
> = {
  amp: ampBeforeAsking,
  cline: clineBeforeAsking,
  crush: crushBeforeAsking,
  goose: gooseBeforeAsking,
  kilo: kiloBeforeAsking,
  opencode: opencodeBeforeAsking,
  pi: piBeforeAsking,
};

/** Whether a call in Claude Code's shape says which tool it is. */
function namesTool(call: ToolCall): boolean {
  return typeof call.tool_name === "string" && call.tool_name.trim() !== "";
}

/**
 * The answer for a call settled without asking, before the key is needed:
 * a verdict to print, `null` to print nothing, or `undefined` to ask.
 */
export function answeredBeforeAsking(
  call: ToolCall,
  kind: HookClient,
  apiUrl: string,
  where?: Where
): Verdict | null | undefined {
  // Asking through VariantGate's own MCP server needs no approval first;
  // the MCP server may have a key when the hook does not.
  if (kind === "cursor" && asksThroughUs(call, apiUrl)) {
    return ["allow", "A call to the approvals service itself."];
  }
  const own = OWN_EARLY[kind];
  if (own) {
    return own(call);
  }
  // A call the hook cannot read is never put to a person as "unknown".
  const unread =
    (kind === "cursor" && !readsAs(call)) ||
    (kind === "copilot" && !readsAsCopilot(call)) ||
    ((kind === "qwen-code" || kind === "droid") && !namesTool(call));
  if (unread) {
    return ["deny", "The hook could not read this call, so it was blocked."];
  }
  // The plugin runs the hook before Write and Edit too, only to catch an
  // edit to Claude Code's own settings; every other edit is left to Claude
  // Code's own rules.
  const edit = kind === "claude-code" ? editCheck(call, where) : undefined;
  if (edit !== undefined) {
    return edit === "ask" ? undefined : null;
  }
  // Claude Code's own questions to the person at the terminal, such as a
  // multiple-choice question or a plan to accept, stay at the terminal.
  const onRequest =
    kind === "claude-code" && call.hook_event_name === PERMISSION_REQUEST;
  if (onRequest && TERMINAL_TOOLS.has(call.tool_name ?? "")) {
    return null;
  }
  return undefined;
}
