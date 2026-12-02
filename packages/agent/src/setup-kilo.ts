/**
 * Adding the approval hook to Kilo (the Kilo Code CLI): the OpenCode plugin
 * (`setup-opencode.ts`), written to `~/.config/kilo/plugins/variantgate.js`
 * (under `$XDG_CONFIG_HOME` when that is set), running `variantgate hook kilo`.
 * Kilo, like OpenCode, skips a plugin that fails to load and runs every call
 * without it, so the file stays plain JavaScript.
 */

import type { System } from "./command.js";
import { KILO_LOOK_ONLY } from "./hook-kilo.js";
import type { Added, HookSpec } from "./setup-json.js";
import {
  addPlugin,
  type Flavor,
  pluginEntry,
  pluginPath,
  pluginWarning,
} from "./setup-opencode.js";

export const KILO: Flavor = {
  folder: "kilo",
  lookOnly: KILO_LOOK_ONLY,
  name: "Kilo",
  tool: "kilo",
  waitVariable: "VARIANTGATE_KILO_HOOK_WAIT",
};

export function addKiloPlugin(text: string | undefined, spec: HookSpec): Added {
  return addPlugin(text, spec, KILO);
}

export function kiloEntry(spec: HookSpec): string {
  return pluginEntry(spec, KILO);
}

export function kiloPath(system: System): string {
  return pluginPath(system, KILO);
}

export function kiloWarning(system: System): Promise<string | undefined> {
  return pluginWarning(system, KILO);
}
