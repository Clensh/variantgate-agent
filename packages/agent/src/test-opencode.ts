/** Calls as the OpenCode plugin sends them to the hook, and a runner for them. */

import { runHook } from "./test-support.js";

/** A shell command, as the plugin sends it from OpenCode 1.19.6. */
export const SHELL = {
  opencode: {
    args: { command: "rm -rf build", description: "Remove the build" },
    directory: "/repo",
    mcpServers: ["my.shop", "github"],
    tool: "bash",
  },
};

/** The same call to another tool, with `args` as its arguments. */
export function callTo(tool: string, args: unknown, mcpServers?: unknown) {
  return {
    opencode: {
      ...SHELL.opencode,
      args,
      tool,
      ...(mcpServers === undefined ? {} : { mcpServers }),
    },
  };
}

/** Runs the OpenCode hook (or `kind`) on `call` and returns the JSON object it printed. */
export async function opencode(
  answers: Parameters<typeof runHook>[1],
  statuses: number[] = [],
  call: unknown = SHELL,
  env: Record<string, string | undefined> = {},
  kind = "opencode"
) {
  const run = await runHook(call, answers, statuses, kind, env);
  return { ...run, answer: JSON.parse(run.printed[0] ?? "null") };
}

/** Runs the Kilo hook, which reads the same plugin calls, on `call`. */
export function kilo(
  answers: Parameters<typeof runHook>[1],
  statuses: number[] = [],
  call: unknown = SHELL,
  env: Record<string, string | undefined> = {}
) {
  return opencode(answers, statuses, call, env, "kilo");
}
