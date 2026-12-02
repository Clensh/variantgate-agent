/**
 * Adding the approval hook to Amp: a plugin file of its own,
 * `~/.config/amp/plugins/variantgate.ts` (under `$XDG_CONFIG_HOME` when that
 * is set), which Amp loads with its other system plugins. Its `tool.call`
 * handler runs `variantgate hook amp` for every tool that does more than
 * look and returns `allow` only for a yes; anything else, a hook that cannot
 * start or answer included, is `reject-and-continue` with the reason (see
 * `hook-amp.ts`). It shares how it starts and reads the hook with the
 * OpenCode plugin (`setup-opencode.ts`); only its export differs.
 */

import type { System } from "./command.js";
import { AMP_HOOK_WAIT_SECONDS, AMP_LOOK_ONLY } from "./hook-amp.js";
import type { Added, HookSpec } from "./setup-json.js";
import {
  addPlugin,
  type Flavor,
  pluginEntry,
  pluginPath,
} from "./setup-opencode.js";

/** Amp's plugin export: the `tool.call` handler. */
function ampTail(): string {
  return `// Amp's own helpers read a shell call's command and the files a call
// changes, so the person sees what Amp itself would name.
function shellOf(amp, event) {
  try {
    return amp.helpers.shellCommandFromToolCall(event) ?? null;
  } catch {
    return null;
  }
}

function filesOf(amp, event) {
  try {
    const changed = amp.helpers.filesModifiedByToolCall(event) ?? [];
    return changed.map((uri) => amp.helpers.filePathFromURI(uri));
  } catch {
    return [];
  }
}

export const description =
  "VariantGate: a person approves each command, file change, web fetch and MCP tool call. Anything but a yes blocks it.";

export default function (amp) {
  amp.on("tool.call", async (event) => {
    if (LOOK_ONLY.has(event.tool)) {
      return { action: "allow" };
    }
    let answer;
    try {
      answer = await ask({
        files: filesOf(amp, event),
        input: event.input,
        shell: shellOf(amp, event),
        thread: event.thread?.id,
        tool: event.tool,
      });
    } catch {
      answer = undefined;
    }
    if (answer?.decision === "allow") {
      return { action: "allow" };
    }
    return {
      action: "reject-and-continue",
      message: \`VariantGate: \${answer?.reason ?? NO_ANSWER}\`,
    };
  });
}
`;
}

export const AMP: Flavor = {
  file: "variantgate.ts",
  folder: "amp",
  lookOnly: AMP_LOOK_ONLY,
  name: "Amp",
  payload: "amp",
  tail: ampTail,
  tool: "amp",
  wait: AMP_HOOK_WAIT_SECONDS,
  waitVariable: "VARIANTGATE_AMP_HOOK_WAIT",
};

export function addAmpPlugin(text: string | undefined, spec: HookSpec): Added {
  return addPlugin(text, spec, AMP);
}

export function ampEntry(spec: HookSpec): string {
  return pluginEntry(spec, AMP);
}

export function ampPath(system: System): string {
  return pluginPath(system, AMP);
}
