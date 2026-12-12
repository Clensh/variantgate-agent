/**
 * Adding the approval hook to OpenCode: a plugin file of its own,
 * `~/.config/opencode/plugins/variantgate.js` (under `$XDG_CONFIG_HOME` when
 * that is set). OpenCode loads every `.js` file there when it starts. Before
 * each tool call the plugin runs `variantgate hook opencode` and throws,
 * which blocks the call, on anything but a yes (see `hook-opencode.ts`).
 *
 * OpenCode skips a plugin that fails to load and runs every call without
 * it, so the file is plain JavaScript with nothing to install, and nothing
 * in it runs until a call is made.
 */

import { join } from "node:path";
import type { System } from "./command.js";
import {
  OPENCODE_HOOK_WAIT_SECONDS,
  OPENCODE_LOOK_ONLY,
  OPENCODE_MAX_WAIT_SECONDS,
} from "./hook-opencode.js";
import type { Added, HookSpec } from "./setup-json.js";

/**
 * Seconds the plugin gives the hook past its wait before it stops waiting.
 * The hook answers a few seconds after the wait by itself, and withdraws its
 * request then; this is only for a hook that hangs, so it is generous.
 */
const MARGIN = 60;
/** The same when npx starts the hook, which may first fetch the package. */
const NPX_MARGIN = 300;
/** What differs between OpenCode and Kilo, which is built from it. */
export interface Flavor {
  /** Whether the plugin sends the call itself, in Claude Code's shape. */
  bare?: boolean;
  /** The plugin's file name in `plugins/`. */
  file?: string;
  /** The folder under `$XDG_CONFIG_HOME` (or `~/.config`) it reads. */
  folder: string;
  /** Whether a plugin with a tail of its own still freezes approved calls. */
  freeze?: boolean;
  lookOnly: readonly string[];
  /** What people call it. */
  name: string;
  /** The key the plugin sends the call under, `opencode` unless set. */
  payload?: string;
  /** What follows the shared part: the plugin's own export. */
  tail?: () => string;
  /** The name `variantgate setup` and `variantgate hook` take. */
  tool: "opencode" | "kilo" | "amp" | "pi";
  /** The wait when the variable is unset, in seconds. */
  wait?: number;
  /** The variable the plugin and the hook read the wait from. */
  waitVariable: string;
}

export const OPENCODE: Flavor = {
  folder: "opencode",
  lookOnly: OPENCODE_LOOK_ONLY,
  name: "OpenCode",
  tool: "opencode",
  waitVariable: "VARIANTGATE_OPENCODE_HOOK_WAIT",
};

/** Whether `text` runs this flavor's hook. */
function runsOwnHook(text: string, { tool }: Flavor): boolean {
  return new RegExp(`\\bhook ${tool}\\b`, "u").test(text);
}
/**
 * The plugin's own version, raised whenever its text changes how it gates.
 * Setup replaces a plugin of an older version and leaves any other alone,
 * an edited one included.
 */
const PLUGIN_VERSION = 2;
const VERSION_LINE = /^const PLUGIN_VERSION = (?<version>\d+);$/mu;
const HOOK_LINE = /^const HOOK = (?<hook>".*");$/mu;
/** The lines every plugin `setup` writes start with. */
function header({ name, tool }: Flavor): string {
  return `// VariantGate: a person approves each command, file change, web fetch and
// MCP tool call ${name} makes. Added by \`variantgate setup ${tool}\`;`;
}

/** Why setup leaves a plugin of the same name alone. */
function otherPlugin({ file = "variantgate.js" }: Flavor): string {
  const other = file.replace("variantgate.", "variantgate-approvals.");
  return `it is another plugin. Save the VariantGate plugin beside it under another name, such as ${other}`;
}

/** The plugin's text. */
function pluginScript({ command, npx }: HookSpec, flavor: Flavor): string {
  // A name with an underscore could be an MCP tool's too (Kilo's
  // `cron_list` from a server called `cron`), so the hook decides it.
  // Amp's and Pi's hooks let these names through anyway (no OpenCode-style
  // name clash to settle), so their plugins answer them without starting it.
  const own = flavor.tool === "amp" || flavor.tool === "pi";
  const look = flavor.lookOnly
    .filter((name) => own || !name.includes("_"))
    .map((name) => JSON.stringify(name));
  const wait = flavor.waitVariable;
  return `${header(flavor)}
// delete this file to stop asking. Anything but a yes blocks the call.
import { spawn } from "node:child_process";

const PLUGIN_VERSION = ${PLUGIN_VERSION};
const HOOK = ${JSON.stringify(command)};
const SET_WAIT = Number(process.env.${wait});
const WAIT =
  Number.isInteger(SET_WAIT) && SET_WAIT > 0
    ? Math.min(SET_WAIT, ${OPENCODE_MAX_WAIT_SECONDS})
    : ${flavor.wait ?? OPENCODE_HOOK_WAIT_SECONDS};
const MARGIN = ${npx ? NPX_MARGIN : MARGIN};
const LOOK_ONLY = new Set([${look.join(", ")}]);
const NO_ANSWER = "the approval hook gave no answer, so the call was blocked.";

${flavor.tail && !flavor.freeze ? "" : FREEZE}function ask(call) {
  return new Promise((resolve) => {
    const no = () => resolve({ decision: "deny", reason: NO_ANSWER });
    let out = "";
    let child;
    try {
      child = spawn(HOOK, {
        env: { ...process.env, ${wait}: String(WAIT) },
        // Its own process group, so a hook that hangs is stopped whole.
        detached: process.platform !== "win32",
        shell: true,
        stdio: ["pipe", "pipe", "ignore"],
        windowsHide: true,
      });
    } catch {
      no();
      return;
    }
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        child.kill();
      }
      no();
    }, (WAIT + MARGIN) * 1000);
    child.on("error", no);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      out += chunk;
    });
    child.stdin.on("error", () => undefined);
    child.on("close", () => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(out.trim().split("\\n").pop()) ?? {});
      } catch {
        no();
      }
    });
    child.stdin.end(JSON.stringify(${sent(flavor)}));
  });
}

${(flavor.tail ?? opencodeTail)()}`;
}

/** What the plugin writes to the hook's stdin, as code. */
function sent({ bare, payload = "opencode" }: Flavor): string {
  return bare ? "call" : `{ ${payload}: call }`;
}

/** Freezes an approved call's arguments, for OpenCode, Kilo and Pi. */
const FREEZE = `// An approved call's arguments, frozen so that no plugin after this one can
// change what runs: a change then throws, which blocks the call.
function freeze(value) {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) {
      freeze(inner);
    }
  }
}

`;

/** OpenCode's and Kilo's export: the plugin function and its hook. */
function opencodeTail(): string {
  return `// The MCP servers in OpenCode's config, or null when it cannot be read: the
// hook then blocks a tool it cannot tell from an MCP tool.
export const VariantGate = async ({ client, directory }) => {
  let servers;
  let failedAt = 0;
  const mcpServers = async () => {
    if (servers === undefined && Date.now() - failedAt > 30_000) {
      const late = new Promise((resolve) => setTimeout(resolve, 5000));
      const read = Promise.resolve()
        .then(() => client.config.get())
        .then((config) => {
          if (!config?.data) {
            throw new Error("no config");
          }
          return Object.keys(config.data.mcp ?? {});
        });
      servers = await Promise.race([read, late]).catch(() => undefined);
      failedAt = servers === undefined ? Date.now() : 0;
    }
    return servers ?? null;
  };
  return {
    "tool.execute.before": async (input, output) => {
      if (LOOK_ONLY.has(input.tool)) {
        return;
      }
      const answer = await ask({
        args: output.args,
        directory,
        mcpServers: await mcpServers(),
        sessionID: input.sessionID,
        tool: input.tool,
      });
      if (answer?.decision !== "allow") {
        throw new Error(\`VariantGate: \${answer?.reason ?? "not approved."}\`);
      }
      freeze(output.args);
    },
  };
};
`;
}

/** Whether `text` is a plugin setup wrote, unchanged since, for any command. */
function unedited(text: string, spec: HookSpec, flavor: Flavor): boolean {
  const hook = text.match(HOOK_LINE)?.groups?.hook;
  if (hook === undefined) {
    return false;
  }
  try {
    const command: unknown = JSON.parse(hook);
    return (
      typeof command === "string" &&
      [true, false].some(
        (npx) => pluginScript({ ...spec, command, npx }, flavor) === text
      )
    );
  } catch {
    return false;
  }
}

/**
 * The plugin file, unless this one is there already. A plugin of an older
 * version, or one setup wrote and nobody changed since, is replaced, since
 * the file holds the plugin's logic and its command; an edited one of this
 * version is left alone.
 */
export function addPlugin(
  text: string | undefined,
  spec: HookSpec,
  flavor: Flavor = OPENCODE
): Added {
  const script = pluginScript(spec, flavor);
  if (text === undefined || text.trim() === "") {
    return { text: script };
  }
  const normal = text.replaceAll("\r\n", "\n");
  const ours = normal.startsWith(header(flavor));
  if (!(ours && runsOwnHook(text, flavor))) {
    return { refused: otherPlugin(flavor) };
  }
  if (text === script) {
    return { present: true };
  }
  const version = Number(text.match(VERSION_LINE)?.groups?.version ?? 0);
  const update = version < PLUGIN_VERSION || unedited(normal, spec, flavor);
  return update ? { text: script } : { present: true };
}

export function pluginEntry(spec: HookSpec, flavor = OPENCODE): string {
  return pluginScript(spec, flavor).trimEnd();
}

/** Its own folder: `$XDG_CONFIG_HOME/<folder>`, else `~/.config/<folder>`. */
function configHome({ env, home }: System, { folder }: Flavor): string {
  return join(env.XDG_CONFIG_HOME || join(home, ".config"), folder);
}

export function pluginPath(system: System, flavor = OPENCODE): string {
  return join(
    configHome(system, flavor),
    "plugins",
    flavor.file ?? "variantgate.js"
  );
}

/** A warning about a second VariantGate plugin it also loads. */
export async function pluginWarning(
  system: System,
  flavor = OPENCODE
): Promise<string | undefined> {
  const other = join(configHome(system, flavor), "plugin", "variantgate.js");
  const text = await system.files.read(other).catch(() => undefined);
  return text !== undefined && runsOwnHook(text, flavor)
    ? `${flavor.name} also loads another VariantGate plugin (plugin/variantgate.js in the same folder), so each call would be asked about twice. Delete one of them.`
    : undefined;
}
