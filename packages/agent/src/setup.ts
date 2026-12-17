/**
 * `variantgate setup claude-code|codex|gemini|cursor|copilot|cline|opencode|qwen-code|kilo|droid|amp|crush|pi`: connect this computer if it
 * is not connected yet, then add the approval hook to that coding agent's
 * own settings, so its shell commands wait for a yes from the inbox.
 *
 * A settings file is changed only when it can be read safely: the old one is
 * kept beside it, the new one is moved into place whole, and a file that is
 * a link or holds something unexpected is left alone with the entry printed
 * for the person to add.
 *
 * Exit codes: 0 the hook is in place, 1 the login was denied, 2 anything else.
 */

import type { Io } from "./cli.js";
import { APPROVED_EXIT, DEFAULT_API_URL, MISTAKE_EXIT } from "./command.js";
import { commandName } from "./command-name.js";
import { apiUrlOf, findKey, readCredentials } from "./credentials.js";
import { type LoginOptions, login } from "./login.js";
import { replaceFile } from "./replace-file.js";
import type { HookSpec } from "./setup-json.js";
import { hookSpec } from "./setup-program.js";
import { TARGETS, type Target, type Tool } from "./setup-targets.js";
import { NPX_COMMAND, PACKAGE_SITE } from "./version.js";

export interface SetupOptions extends LoginOptions {
  /** Print the entry and change nothing. */
  print?: boolean;
}

const SETTINGS_MODE = 0o600;
const INBOX = "https://variantgate.com/inbox";
const INSTALL = `npm install --global ${PACKAGE_SITE}/sdk/variantgate-agent-latest.tgz`;
type Installed =
  | { done: "added" | "present"; note?: string }
  | { refused: string };

export async function setup(
  io: Io,
  tool: Tool,
  options: SetupOptions
): Promise<number> {
  const target = TARGETS[tool];
  const spec = await hookSpec(io, tool);
  if (options.print) {
    io.stdout(target.entry(spec));
    return APPROVED_EXIT;
  }
  const connected = await connect(io, {
    ...options,
    retry: retryCommand(io, tool, options),
  });
  if (connected !== APPROVED_EXIT) {
    return connected;
  }
  const path = target.path(io);
  const installed = await install(io, target, path, spec);
  // The API the hook will call: the key's own when only a saved one is used.
  const found = await findKey(io, true);
  const apiUrl = "missing" in found ? apiUrlOf(io) : found.apiUrl;
  if ("refused" in installed) {
    // A hook that is a file of its own goes in a new file, never into theirs.
    const how = target.ownFile
      ? "Save this as a file of its own, not inside that one:"
      : "Add this to it yourself:";
    io.stderr(`${path} was not changed: ${installed.refused}. ${how}`);
    io.stdout(target.entry(spec));
    return MISTAKE_EXIT;
  }
  await nextSteps(io, target, installed, path, { apiUrl, spec });
  return APPROVED_EXIT;
}

/** This setup again, as the person typed it, with the flags they gave. */
function retryCommand(io: Io, tool: Tool, options: LoginOptions): string {
  const name =
    options.name === undefined ? "" : ` --name ${JSON.stringify(options.name)}`;
  const browser = options.noBrowser ? " --no-browser" : "";
  return `${commandName(io, apiUrlOf(io))} setup ${tool}${name}${browser}`;
}

/** Logs in first when no key is set or saved for this API. */
export async function connect(io: Io, options: LoginOptions): Promise<number> {
  // A saved key that cannot be read is replaced by logging in, as asked.
  const found = await findKey(io, true);
  const saved = await readCredentials(io).catch(() => undefined);
  if (!("missing" in found)) {
    if (!saved) {
      io.stderr(
        `Using VARIANTGATE_KEY from this shell; no key is saved. The hook finds it only if the agent starts with it too (Gemini CLI hides it unless allowed); run \`${commandName(io, apiUrlOf(io))} login\` to save one.`
      );
    }
    return APPROVED_EXIT;
  }
  if (saved) {
    io.stderr(
      `The key saved for ${saved.api_url} is not for ${apiUrlOf(io)}; logging in replaces it.`
    );
  } else {
    io.stderr(
      "This computer is not connected to VariantGate yet. Log in first."
    );
  }
  return login(io, options);
}

/** Adds the hook to `path`, or says why it did not. */
async function install(
  io: Io,
  target: Target,
  path: string,
  spec: HookSpec
): Promise<Installed> {
  const before = await io.files.read(path);
  const added = target.add(before, spec);
  if ("refused" in added) {
    return added;
  }
  if ("present" in added) {
    io.stderr(`${path} already runs the VariantGate hook. Nothing to change.`);
    return { done: "present", note: added.note };
  }
  const refused = await keepAndReplace(io, path, before, added.text);
  if (refused) {
    return { refused };
  }
  io.stderr(`Added the approval hook to ${path}.`);
  return { done: "added", note: added.note };
}

/**
 * Keeps `before` in a file beside `path` and puts `text` in its place, or
 * says why it did not: a link would be replaced by a new file.
 */
export async function keepAndReplace(
  io: Io,
  path: string,
  before: string | undefined,
  text: string
): Promise<string | undefined> {
  if (await io.files.isLink(path)) {
    return "it is a link to another file, which a new file would replace";
  }
  if (before !== undefined) {
    const kept = `${path}.${io.now()}.bak`;
    await replaceFile(io, kept, before, SETTINGS_MODE);
    io.stderr(`Saved the file as it was in ${kept}.`);
  }
  await replaceFile(io, path, text, SETTINGS_MODE);
  return undefined;
}

/** What to do next, and how to undo a hook that was just added to `path`. */
async function nextSteps(
  io: Io,
  target: Target,
  { done, note }: { done: "added" | "present"; note?: string },
  path: string,
  { apiUrl, spec: { command } }: { apiUrl: string; spec: HookSpec }
) {
  const inbox =
    apiUrl === DEFAULT_API_URL ? `your inbox, ${INBOX}` : "your inbox";
  // A hook already there may say what it does instead of the usual next step.
  io.stderr(done === "added" || !note ? target.next : note);
  if (done === "added" && note) {
    io.stderr(note);
  }
  const warning = await target.warning?.(io);
  if (warning) {
    io.stderr(warning);
  }
  io.stderr(
    `Approve or deny each one in ${inbox}, or from your phone with notifications on.`
  );
  io.stderr(`Try it: ask ${target.name} to run \`echo hello\` in the shell.`);
  if (done === "added" && command.startsWith(NPX_COMMAND)) {
    const stopped = target.failsClosed
      ? `${target.name} blocks the call`
      : "the call is not stopped";
    io.stderr(
      `The hook starts through npx. If npx cannot start it (its cache cleared and no network), ${stopped}. For a hook that does not need npx, run \`${INSTALL}\` and replace "${NPX_COMMAND}" with "variantgate" in the hook's command.`
    );
  }
  const folder = io.env.VARIANTGATE_CONFIG_DIR
    ? "VARIANTGATE_CONFIG_DIR"
    : io.env.XDG_CONFIG_HOME && "XDG_CONFIG_HOME";
  if (folder) {
    io.stderr(
      `The key is saved where ${folder} points; ${target.name} must start with the same ${folder} for the hook to find it.`
    );
  }
  if (done === "added") {
    io.stderr(
      target.ownFile
        ? `To undo, delete ${path}.`
        : `To undo, remove every entry that runs ${command} from ${path}.`
    );
  }
}
