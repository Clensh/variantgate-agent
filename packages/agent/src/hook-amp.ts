/**
 * What differs for Amp, which runs every tool without asking unless a plugin
 * says otherwise. `variantgate setup amp` writes a plugin (`setup-amp.ts`)
 * whose `tool.call` handler runs `variantgate hook amp` for every tool that
 * does more than look, sends it
 * `{ amp: { tool, input, thread, shell, files } }` on stdin and reads
 * `{ decision, reason }` back. The plugin returns `allow` only for a yes and
 * `reject-and-continue` with the reason for anything else, so the model is
 * told why and goes on with other work.
 *
 * Amp's plugin API (`@ampcode/plugin`) fires `tool.call` for tools that run
 * on the machine: its shell, file and web tools, MCP servers configured on
 * that machine and plugin tools, also when a subagent calls them. It does
 * not fire for tools that run on Amp's servers or for MCP servers connected
 * in Amp's web settings, which this hook therefore never sees.
 *
 * `shell` and `files` are what Amp's own helpers
 * (`shellCommandFromToolCall`, `filesModifiedByToolCall`) read from the call,
 * so the person sees the command and the files Amp itself would name.
 */

import { mcpAction, namedAction } from "./mcp-action.js";
import type { ApprovalRequest } from "./types.js";

/**
 * How long the Amp hook waits for a person by default. Amp documents no
 * time limit on a plugin's answer; `VARIANTGATE_AMP_HOOK_WAIT` changes it,
 * in the plugin and the hook alike.
 */
export const AMP_HOOK_WAIT_SECONDS = 120;

/**
 * Amp's tools that only look: the plugin lets them go ahead without asking.
 * Generic names another plugin or a local MCP server could also give a tool
 * of its own (`search_documents`, `update_todo`) are left out, so they ask.
 * Every other tool, including any added later, every plugin tool and every
 * MCP tool, waits for a yes.
 */
export const AMP_LOOK_ONLY = [
  "Read",
  "Grep",
  "glob",
  "Glob",
  "get_diagnostics",
  "shell_command_status",
  "read_thread",
  "find_thread",
  "ask_context_window",
  "search_amp_documentation",
] as const;

const LOOK_ONLY: ReadonlySet<string> = new Set(AMP_LOOK_ONLY);

/** What the plugin sends the hook on stdin, under `amp`. */
export interface AmpCall {
  amp?: unknown;
}

interface Read {
  files: string[];
  input: Record<string, unknown>;
  shell?: { command: string; dir?: string };
  thread?: string;
  tool: string;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function word(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function shellOf(value: unknown): Read["shell"] {
  const shell = record(value);
  const command = word(shell?.command);
  if (command === undefined) {
    return undefined;
  }
  const dir = word(shell?.dir);
  return dir ? { command, dir } : { command };
}

/** The call as the plugin sent it, or `undefined` if it cannot be read. */
export function ampCall(call: AmpCall): Read | undefined {
  const sent = record(call.amp);
  const tool = word(sent?.tool);
  if (tool === undefined) {
    return undefined;
  }
  const files = Array.isArray(sent?.files)
    ? sent.files.filter((file): file is string => word(file) !== undefined)
    : [];
  return {
    files,
    input: record(sent?.input) ?? {},
    shell: shellOf(sent?.shell),
    thread: word(sent?.thread),
    tool,
  };
}

/** Amp's shell tools: the plugin's `shell` names their command. */
const SHELL_TOOLS = new Set(["shell_command", "Bash", "async_shell_command"]);

const FILE_TOOLS: Record<string, [string, string]> = {
  apply_patch: ["file.edit", "Apply a patch to"],
  create_file: ["file.write", "Write or create the file"],
  delete_file: ["file.delete", "Delete the file"],
  edit_file: ["file.edit", "Edit the file"],
};

function text(input: Record<string, unknown>, key: string): string {
  return typeof input[key] === "string" ? input[key] : "";
}

/** The command of a shell call: Amp's reading, else the tool's own field. */
function commandOf(read: Read): string {
  return (
    read.shell?.command ||
    text(read.input, "command") ||
    text(read.input, "cmd")
  );
}

function fileSummary(
  read: Read,
  [action, words]: [string, string]
): [string, string] {
  const named = read.files.length > 0 ? read.files : [text(read.input, "path")];
  const shown = named.filter(Boolean).join(", ");
  return [action, `${words} ${shown || "(Amp named no file)"}`];
}

/** The action and summary for one of Amp's tools. */
export function describeAmpTool(read: Read): [string, string] {
  const { input, tool } = read;
  if (SHELL_TOOLS.has(tool)) {
    const command = commandOf(read);
    return [
      "shell.run",
      command
        ? `Run the command: ${command}`
        : "Run a command the hook could not read",
    ];
  }
  const file = Object.hasOwn(FILE_TOOLS, tool) ? FILE_TOOLS[tool] : undefined;
  if (file) {
    return fileSummary(read, file);
  }
  if (tool === "read_web_page") {
    const url = text(input, "url");
    return ["web.fetch", url ? `Fetch ${url}` : "Fetch a web page"];
  }
  if (tool === "web_search") {
    const query = text(input, "query") || text(input, "objective");
    return ["web.search", query ? `Search the web for: ${query}` : "Search"];
  }
  // A tool's own name may hold `__` too: keep all of it, so two tools never
  // share an action and a rule for one never covers the other.
  const [prefix, server, ...rest] = tool.split("__");
  const name = rest.join("__");
  if (prefix === "mcp" && server && name) {
    return [
      mcpAction(server, name),
      `Use ${name} from the ${server} MCP server`,
    ];
  }
  return [namedAction("tool", tool), `Use the ${tool} tool`];
}

/**
 * The approval request for an Amp tool call. A shell call's folder and the
 * files Amp says a call changes come first, under names no argument has.
 */
export function ampRequest(
  call: AmpCall,
  bound: (details: Record<string, unknown>) => Record<string, unknown>
): ApprovalRequest {
  const read = ampCall(call) ?? { files: [], input: {}, tool: "unknown" };
  const [action, summary] = describeAmpTool(read);
  const added: Record<string, unknown> = {};
  if (read.shell?.dir) {
    // `cwd`, which the self-edit guard reads as the folder relative paths
    // in the command start from.
    added[freeName(read.input, "cwd")] = read.shell.dir;
  }
  if (read.files.length > 0) {
    added[freeName(read.input, "files")] = read.files;
  }
  return { action, details: bound({ ...added, ...read.input }), summary };
}

/** `key`, or `amp_<key>` (and so on) when an argument already has it. */
function freeName(input: Record<string, unknown>, key: string): string {
  let name = key;
  while (name in input) {
    name = `amp_${name}`;
  }
  return name;
}

/** The thread a call belongs to, which becomes its run. */
export function ampThread(call: AmpCall): string | undefined {
  return ampCall(call)?.thread;
}

/**
 * The answer for a call settled without asking: an allow for the tools that
 * only look, a deny for a call the hook cannot read, else `undefined`.
 */
export function ampBeforeAsking(
  call: AmpCall
): ["allow" | "deny", string] | undefined {
  const read = ampCall(call);
  if (!read) {
    return ["deny", "The hook could not read this call, so it was blocked."];
  }
  return LOOK_ONLY.has(read.tool)
    ? ["allow", "A tool that only looks."]
    : undefined;
}
