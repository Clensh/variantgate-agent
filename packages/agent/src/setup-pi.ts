/**
 * Adding the approval hook to Pi: an extension file of its own,
 * `~/.pi/agent/extensions/variantgate.js` (under `$PI_CODING_AGENT_DIR` when
 * that is set), which Pi loads with its other global extensions. Its
 * `tool_call` handler runs `variantgate hook pi` for every tool that does
 * more than look and lets the call run only on a yes; anything else, a hook
 * that cannot start or answer included, blocks the call with the reason
 * (see `hook-pi.ts`). It shares how it starts and reads the hook with the
 * OpenCode plugin (`setup-opencode.ts`); only its export differs.
 */

import { join } from "node:path";
import type { System } from "./command.js";
import { PI_HOOK_WAIT_SECONDS, PI_LOOK_ONLY } from "./hook-pi.js";
import type { Added, HookSpec } from "./setup-json.js";
import { addPlugin, type Flavor, pluginEntry } from "./setup-opencode.js";
import type { Target } from "./setup-targets.js";

/** Pi's extension export: the `tool_call` handler. */
function piTail(): string {
  return `// Pi's id for the session, when it has one.
function sessionOf(ctx) {
  try {
    return ctx.sessionManager?.getSessionId?.() ?? undefined;
  } catch {
    return undefined;
  }
}

export default function (pi) {
  pi.on("tool_call", async (event, ctx) => {
    if (LOOK_ONLY.has(event.toolName)) {
      return undefined;
    }
    let answer;
    try {
      answer = await ask({
        cwd: ctx.cwd,
        hook_event_name: "PreToolUse",
        session_id: sessionOf(ctx),
        tool_input: event.input,
        tool_name: event.toolName,
      });
    } catch {
      answer = undefined;
    }
    if (answer?.decision === "allow") {
      freeze(event.input);
      return undefined;
    }
    return {
      block: true,
      reason: \`VariantGate: \${answer?.reason ?? NO_ANSWER}\`,
    };
  });
}
`;
}

export const PI: Flavor = {
  bare: true,
  file: "variantgate.js",
  folder: "pi",
  freeze: true,
  lookOnly: PI_LOOK_ONLY,
  name: "Pi",
  tail: piTail,
  tool: "pi",
  wait: PI_HOOK_WAIT_SECONDS,
  waitVariable: "VARIANTGATE_PI_HOOK_WAIT",
};

export function addPiExtension(
  text: string | undefined,
  spec: HookSpec
): Added {
  return addPlugin(text, spec, PI);
}

export function piEntry(spec: HookSpec): string {
  return pluginEntry(spec, PI);
}

/** Pi's own folder: `$PI_CODING_AGENT_DIR`, else `~/.pi/agent`. */
export function piPath({ env, home }: System): string {
  const agent = env.PI_CODING_AGENT_DIR || join(home, ".pi", "agent");
  return join(agent, "extensions", "variantgate.js");
}

const SETUP_LINES =
  /^\/\/ MCP tool call Pi makes\. .*\n\/\/ delete this file .*$/mu;
const HOOK_LINE = /^const HOOK = .*$/mu;

export const PI_TARGET: Target = {
  add: addPiExtension,
  entry: piEntry,
  failsClosed: true,
  name: "Pi",
  next: "Restart Pi, or run /reload in a running session. Every shell command, file change, codemode script and MCP tool call it makes now waits for a yes; a no blocks that call and tells the model why.",
  ownFile: true,
  path: piPath,
};

/** The repository Pi installs the extension package from. */
export const PI_PACKAGE = "git:github.com/Clensh/variantgate-pi";

/**
 * The extension in the public package (`integrations/pi`): the one setup
 * writes, but it runs the `variantgate` runner bundled beside it with
 * Node.js, so installing the package downloads nothing when a call is made.
 */
export function piPackageEntry(): string {
  const spec = { command: "", npx: false, timeout: 180, windows: false };
  const runner =
    'fileURLToPath(new URL("../hooks/variantgate.mjs", import.meta.url))';
  return piEntry(spec)
    .replace(
      SETUP_LINES,
      `// MCP tool call Pi makes. From the Pi package ${PI_PACKAGE};\n// \`pi remove ${PI_PACKAGE}\` stops asking. Anything but a yes blocks the call.`
    )
    .replace(
      'import { spawn } from "node:child_process";',
      'import { spawn } from "node:child_process";\nimport { fileURLToPath } from "node:url";'
    )
    .replace(HOOK_LINE, `const HOOK = \`node "\${${runner}}" hook pi\`;`);
}
