import { fileURLToPath } from "node:url";
import { simulate, withoutKey } from "../hook-replay.mjs";

const runner = fileURLToPath(
  new URL("../../hooks/variantgate.mjs", import.meta.url)
);
const command = "git push origin main";
const shell = {
  cwd: "/repo",
  hook_event_name: "PreToolUse",
  tool_input: { command },
  tool_name: "Bash",
};
const qwen = { ...shell, tool_name: "run_shell_command" };

export const clients = new Map([
  ["claude-code", shell],
  ["codex", shell],
  ["gemini", { ...qwen, hook_event_name: "BeforeTool" }],
  [
    "cursor",
    { command, cwd: "/repo", hook_event_name: "beforeShellExecution" },
  ],
  ["copilot", { toolArgs: { command }, toolName: "bash" }],
  [
    "cline",
    {
      hookName: "tool_call",
      preToolUse: {
        parameters: { commands: JSON.stringify([command]) },
        toolName: "run_commands",
      },
      tool_call: {
        id: "call_0",
        input: { commands: [command] },
        name: "run_commands",
      },
    },
  ],
  ["qwen-code", qwen],
]);

const approved = { allowed: true, paused: false, status: "approved" };
const decisions = new Map([
  [
    "denied",
    {
      allowed: false,
      decision_note: "Keep it local",
      paused: false,
      status: "denied",
    },
  ],
  ["paused", { ...approved, allowed: false, paused: true }],
  [
    "edited",
    { ...approved, approved_summary: "Push only to staging", changed: true },
  ],
  ["approved", approved],
]);

export async function replay(kind, scenario) {
  const event = clients.get(kind);
  if (!event) {
    throw new Error("Unknown client");
  }
  const plugin = { event, kind, runner };
  if (scenario === "unconfigured") {
    return await withoutKey(plugin);
  }
  const decision = decisions.get(scenario);
  if (!decision) {
    throw new Error("Unknown scenario");
  }
  return await simulate(plugin, decision);
}

export const scenarios = ["unconfigured", ...decisions.keys()];

// Name the field the client actually receives. Silence and context have
// different meanings from an explicit grant.
export function describe({ code, stdout }) {
  if (code === 2) {
    return "exit 2";
  }
  if (stdout === "") {
    return "silent";
  }
  const output = JSON.parse(stdout);
  const hook = output.hookSpecificOutput;
  if (typeof output.cancel === "boolean") {
    return `cancel=${output.cancel}`;
  }
  if (hook?.permissionDecision) {
    return hook.permissionDecision;
  }
  if (hook?.additionalContext) {
    return "context";
  }
  return (
    output.permissionDecision ??
    output.permission ??
    output.decision ??
    "unknown"
  );
}
