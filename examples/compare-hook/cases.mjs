import { fileURLToPath } from "node:url";
import { invoke, simulate, withoutKey } from "../hook-replay.mjs";

const runner = fileURLToPath(
  new URL("../../hooks/variantgate.mjs", import.meta.url)
);
function shellEvents(command) {
  const shell = {
    cwd: "/repo",
    hook_event_name: "PreToolUse",
    tool_input: { command },
    tool_name: "Bash",
  };
  const qwen = { ...shell, tool_name: "run_shell_command" };

  const bash = { ...shell, tool_name: "bash" };
  const opencode = {
    opencode: {
      args: { command },
      directory: "/repo",
      mcpServers: [],
      tool: "bash",
    },
  };
  return new Map([
    [
      "amp",
      {
        amp: {
          files: [],
          input: { command, workdir: "/repo" },
          shell: { command, dir: "/repo" },
          tool: "shell_command",
        },
      },
    ],
    ["crush", bash],
    ["droid", { ...shell, tool_name: "Execute" }],
    ["goose", { ...shell, tool_name: "shell" }],
    ["kilo", opencode],
    ["opencode", opencode],
    ["pi", bash],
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
}

export const clients = shellEvents("git push origin main");

export async function inbox(kind) {
  const event = shellEvents("echo variantgate-hook-comparison").get(kind);
  if (!event) {
    throw new Error("Unknown client");
  }
  const {
    HOME,
    XDG_CONFIG_HOME,
    VARIANTGATE_API_URL,
    VARIANTGATE_CONFIG_DIR,
    VARIANTGATE_KEY,
  } = process.env;
  return await invoke(
    { event, kind, runner },
    {
      HOME,
      VARIANTGATE_API_URL,
      VARIANTGATE_CONFIG_DIR,
      VARIANTGATE_KEY,
      XDG_CONFIG_HOME,
    },
    180_000
  );
}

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
  ["expired", { allowed: false, paused: false, status: "expired" }],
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
