/** The approval request a tool call stands for, for each hook client. */

import { type AmpCall, ampRequest, ampThread } from "./hook-amp.js";
import { type ClineCall, clineRequest } from "./hook-cline.js";
import {
  type CopilotCall,
  copilotArgs,
  describeCopilotTool,
} from "./hook-copilot.js";
import { describeCrushTool } from "./hook-crush.js";
import { type CursorCall, describeCursorCall } from "./hook-cursor.js";
import { describeDroidTool } from "./hook-droid.js";
import { describeGeminiTool, type McpContext } from "./hook-gemini.js";
import { describeGooseTool } from "./hook-goose.js";
import { type OpencodeCall, opencodeRequest } from "./hook-opencode.js";
import { describePiTool } from "./hook-pi.js";
import { describeQwenTool } from "./hook-qwen.js";
import { mcpAction } from "./mcp-action.js";
import { cutPaths, pathWords } from "./patch-files.js";
import { toolRun } from "./run.js";
import { TOOLS, type Tool } from "./setup-targets.js";
import type { ApprovalRequest } from "./types.js";

const MAX_SUMMARY = 2000;
/** The most of any one tool argument that is shown to the person deciding. */
const MAX_DETAIL = 1000;
/** The most tool arguments shown, so the request stays far below the API's size limit. */
export const MAX_DETAILS = 20;
/** Any white space. */
const SPACE = /\s/u;
/** The most files listed for cut or left-out arguments. */
const MAX_CUT_PATHS = 50;
const MAX_ACTION = 200;

/** The clients `variantgate hook` answers: every setup target, and goose, whose plugin is its only setup. */
export const HOOK_CLIENTS: readonly HookClient[] = [...TOOLS, "goose"];
export type HookClient = Tool | "goose";

export function isHookClient(value: string | undefined): value is HookClient {
  return (HOOK_CLIENTS as readonly (string | undefined)[]).includes(value);
}

/**
 * What a client sends its hook on stdin: `PreToolUse`, `BeforeTool`,
 * Cursor's own shell and MCP events, Copilot's, Cline's and OpenCode's calls.
 */
export interface ToolCall
  extends CopilotCall,
    ClineCall,
    OpencodeCall,
    AmpCall {
  /** Cursor's id for the chat the call is in. */
  conversation_id?: unknown;
  /** Set by Cursor, also when it runs Claude Code's hooks. */
  cursor_version?: unknown;
  cwd?: string;
  /** Cursor's id for one reply in that chat. */
  generation_id?: unknown;
  hook_event_name?: string;
  /** Gemini CLI's record of which MCP server and tool this is. */
  mcp_context?: McpContext;
  /** Claude Code's permission mode, such as `bypassPermissions`. */
  permission_mode?: unknown;
  /** Claude Code's, Codex's, Gemini CLI's, Qwen Code's, Droid's, Crush's, goose's and Pi's session. */
  session_id?: unknown;
  /** Copilot CLI's session. */
  sessionId?: unknown;
  /** Cline's task. */
  taskId?: unknown;
  tool_input?: Record<string, unknown>;
  tool_name?: string;
  /** goose's folder for the session. */
  working_dir?: string;
}

/** The approval request a tool call stands for. */
export function requestFor(
  received: ToolCall | CursorCall,
  kind: HookClient = "claude-code"
): ApprovalRequest {
  if (kind === "copilot") {
    return copilotRequest(received as ToolCall);
  }
  if (PLUGIN_SHAPED.has(kind)) {
    const call = received as ToolCall;
    const request = pluginRequest(kind, call);
    return {
      ...request,
      action: request.action.slice(0, MAX_ACTION),
      summary: request.summary.slice(0, MAX_SUMMARY),
    };
  }
  const cursor = kind === "cursor" ? describeCursorCall(received) : undefined;
  if (cursor) {
    return {
      action: cursor.action.slice(0, MAX_ACTION),
      details: boundDetails(cursor.details),
      summary: cursor.summary.slice(0, MAX_SUMMARY),
    };
  }
  const call = received as ToolCall;
  const name = typeof call.tool_name === "string" ? call.tool_name : "unknown";
  const input = isRecord(call.tool_input) ? call.tool_input : {};
  const cwd = call.cwd ?? call.working_dir;
  const shown = cwd ? { ...input, cwd } : input;
  const details = boundDetails(shown);
  const text = (field: string) => String(input[field] ?? "");
  const [action, summary] = describeFor(kind, call, name, text);
  return {
    action: action.slice(0, MAX_ACTION),
    details,
    summary: summary.slice(0, MAX_SUMMARY),
  };
}

/** Clients whose hook gets a call in a shape of its own, not Claude Code's. */
const PLUGIN_SHAPED: ReadonlySet<HookClient> = new Set([
  "cline",
  "opencode",
  "kilo",
  "amp",
]);

function pluginRequest(kind: HookClient, call: ToolCall): ApprovalRequest {
  if (kind === "cline") {
    return clineRequest(call, boundDetails);
  }
  return kind === "amp"
    ? ampRequest(call, boundDetails)
    : opencodeRequest(call, boundDetails);
}

/** The action and summary for a call in Claude Code's shape. */
function describeFor(
  kind: HookClient,
  call: ToolCall,
  name: string,
  text: (field: string) => string
): [string, string] {
  if (kind === "gemini") {
    return describeGeminiTool(name, text, call.mcp_context);
  }
  if (kind === "qwen-code") {
    return describeQwenTool(name, text);
  }
  if (kind === "droid") {
    return describeDroidTool(name, text);
  }
  if (kind === "crush") {
    return describeCrushTool(name, text);
  }
  if (kind === "goose") {
    return describeGooseTool(name, text);
  }
  if (kind === "pi") {
    return describePiTool(name, text);
  }
  return describeTool(
    name,
    text,
    kind === "cursor" || call.cursor_version !== undefined
  );
}

/**
 * The run a tool call belongs to: the session the client named, as
 * `<client>:<id>`, such as `claude-code:3f2a…`. `undefined` when it sent none.
 */
export function runOf(call: ToolCall, client: string): string | undefined {
  const plugin = isRecord(call.opencode) ? call.opencode.sessionID : undefined;
  const session = [
    plugin,
    ampThread(call),
    call.conversation_id,
    call.session_id,
    call.sessionId,
    call.taskId,
    call.generation_id,
  ].find((id) => typeof id === "string" && id.trim() !== "");
  return toolRun(client, session);
}

/**
 * The request for a Copilot CLI tool call: its arguments and folder, never
 * the rest of what Copilot passes (such as its session id).
 */
function copilotRequest(call: ToolCall): ApprovalRequest {
  const name = typeof call.toolName === "string" ? call.toolName : "unknown";
  const args = copilotArgs(call.toolArgs);
  const cwd = typeof call.cwd === "string" ? call.cwd : "";
  const [action, summary] = describeCopilotTool(name, args);
  return {
    action: action.slice(0, MAX_ACTION),
    // The tool's own cwd, if it has one, is what the call acts on.
    details: boundDetails(cwd && !("cwd" in args) ? { cwd, ...args } : args),
    summary: summary.slice(0, MAX_SUMMARY),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describeTool(
  name: string,
  text: (field: string) => string,
  cursor: boolean
): [string, string] {
  // Cursor calls its shell tool Shell, also when it runs Claude Code's hooks.
  if (name === "Bash" || (cursor && name === "Shell")) {
    return ["shell.run", `Run the command: ${text("command")}`];
  }
  if (name === "Write") {
    return ["file.write", `Write the file ${text("file_path")}`];
  }
  if (name === "Edit" || name === "MultiEdit") {
    return ["file.edit", `Edit the file ${text("file_path")}`];
  }
  if (name === "NotebookEdit") {
    return ["file.edit", `Edit the notebook ${text("notebook_path")}`];
  }
  if (name === "WebFetch") {
    return ["web.fetch", `Fetch ${text("url")}`];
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
  return [`tool.${name.toLowerCase()}`, `Use the ${name} tool`];
}

/**
 * Tool arguments, cut to a size a person can read and the API accepts. A
 * file being written can be megabytes; the person sees its start and how
 * much more there is. Every file a cut argument names (a patch's files, a
 * long command's paths), and a one-word path among the arguments left out,
 * is listed in `cut_paths` first, so a change to an agent's own setup late
 * in a long call is still seen.
 */
export function boundDetails(
  details: Record<string, unknown>
): Record<string, unknown> {
  const all = Object.entries(details);
  const named = new Set<string>();
  for (const [, value] of all.slice(MAX_DETAILS)) {
    if (typeof value === "string" && !SPACE.test(value.trim())) {
      for (const word of pathWords(value)) {
        named.add(word);
      }
    }
  }
  const bounded = Object.fromEntries(
    all.slice(0, MAX_DETAILS).map(([name, value]) => {
      const text = typeof value === "string" ? value : JSON.stringify(value);
      if (text === undefined || text.length <= MAX_DETAIL) {
        return [name, value];
      }
      for (const file of cutPaths(text)) {
        named.add(file);
      }
      const more = text.length - MAX_DETAIL;
      return [name, `${text.slice(0, MAX_DETAIL)}… (${more} more characters)`];
    })
  );
  return named.size > 0
    ? { ...bounded, cut_paths: [...named].slice(0, MAX_CUT_PATHS) }
    : bounded;
}
