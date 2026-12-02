/**
 * What the API answers about the MCP tools the approval proxy reports, and
 * how a report is split to fit its limits.
 */

/** Where one reported tool stands. */
export interface ToolPin {
  /** `new` (never approved) or `changed`, while not approved. */
  change?: "changed" | "new";
  name: string;
  /** The review request to watch while the tool waits. */
  request_id?: string;
  /** Only `approved` tools may be shown to the agent. */
  state: "approved" | "denied" | "waiting";
}

/** The API's answer to one report. */
export interface ToolPins {
  /** The review request this report made, if any tool was new or changed. */
  review: string | null;
  tools: ToolPin[];
}

/** The most tools the API takes in one report. */
export const MAX_REPORT_TOOLS = 300;
/** The API refuses a definition over 32 KiB; a little is kept spare. */
export const MAX_DEFINITION_BYTES = 31 * 1024;
/** Under the API's 960 KiB for one report. */
export const MAX_REPORT_BYTES = 900 * 1024;

/** A tool definition as `tools/list` gives it, with a name to go by. */
export interface NamedTool {
  name: string;
  [field: string]: unknown;
}

/** Whether `value` is a tool with a usable name. */
export function isNamedTool(value: unknown): value is NamedTool {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const { name } = value as { name?: unknown };
  return typeof name === "string" && name !== "" && [...name].length <= 200;
}

const encoder = new TextEncoder();

function sizeOf(tool: unknown): number {
  return encoder.encode(JSON.stringify(tool)).length;
}

/**
 * The tools the API can be asked about, split into reports that fit its
 * limits, and the names it cannot be asked about: too large, unnamed or
 * listed twice. Those stay hidden.
 */
export function batches(tools: readonly unknown[]): {
  batches: NamedTool[][];
  refused: string[];
} {
  const named = tools.filter(isNamedTool);
  const counts = new Map<string, number>();
  for (const tool of named) {
    counts.set(tool.name, (counts.get(tool.name) ?? 0) + 1);
  }
  const refused = new Set<string>();
  const out: NamedTool[][] = [];
  let current: NamedTool[] = [];
  let bytes = 0;
  for (const tool of named) {
    const size = sizeOf(tool);
    if ((counts.get(tool.name) ?? 0) > 1 || size > MAX_DEFINITION_BYTES) {
      refused.add(tool.name);
      continue;
    }
    if (current.length >= MAX_REPORT_TOOLS || bytes + size > MAX_REPORT_BYTES) {
      out.push(current);
      current = [];
      bytes = 0;
    }
    current.push(tool);
    bytes += size;
  }
  if (current.length > 0) {
    out.push(current);
  }
  return { batches: out, refused: [...refused] };
}
