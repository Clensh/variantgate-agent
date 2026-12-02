/** Calls as Cline sends them to its PreToolUse hook, and a runner for them. */

import { runHook } from "./test-support.js";

/** A shell command, as Cline CLI 3.0.75 sends it to a PreToolUse hook file. */
export const SHELL = {
  agent_id: "agent_c0cac008",
  hookName: "tool_call",
  iteration: 1,
  preToolUse: {
    parameters: { commands: '["rm -rf build"]' },
    toolName: "run_commands",
  },
  taskId: "conv_1795294984229_jh3s94g",
  tool_call: {
    id: "call_0",
    input: { commands: ["rm -rf build"] },
    name: "run_commands",
  },
  userId: "ada",
  workspaceRoots: ["/repo"],
};

/** The same call to another tool, with `input` as its arguments. */
export function callTo(name: string, input: unknown) {
  return { ...SHELL, tool_call: { id: "call_1", input, name } };
}

/** Runs the Cline hook on `call` and returns the JSON object it printed. */
export async function cline(
  answers: Parameters<typeof runHook>[1],
  statuses: number[] = [],
  call: unknown = SHELL,
  env: Record<string, string | undefined> = {}
) {
  const run = await runHook(call, answers, statuses, "cline", env);
  return { ...run, answer: JSON.parse(run.printed[0] ?? "null") };
}
