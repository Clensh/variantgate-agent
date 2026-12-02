/**
 * `variantgate login`: connect this computer to a workspace in the browser
 * and save the agent key it gets. `variantgate logout`: forget that key.
 *
 * Exit codes: 0 connected (or logged out), 1 the person denied the login,
 * 2 it expired, was refused or the API could not be reached.
 */

import type { Io } from "./cli.js";
import { messageOf } from "./client.js";
import {
  APPROVED_EXIT,
  DEFAULT_API_URL,
  MISTAKE_EXIT,
  NOT_APPROVED_EXIT,
  UsageError,
} from "./command.js";
import {
  apiUrlOf,
  credentialsPath,
  readCredentials,
  saveCredentials,
  trimmed,
} from "./credentials.js";
import { type StartedLogin, startLogin } from "./device-login.js";
import { type Ended, poll } from "./login-poll.js";
import { NPX_COMMAND } from "./version.js";

export interface LoginOptions {
  name?: string;
  noBrowser?: boolean;
  /** The command to run again, when another command logs in on its way. */
  retry?: string;
}

/** The longest name the API takes for a computer. */
const MAX_NAME = 100;
const FALLBACK_NAME = "computer";
/** A link safe to hand to `open`, `xdg-open` or `cmd`: nothing a shell reads. */
const SAFE_URL = /^https?:\/\/[\w.:/?=-]+$/u;

/** Why a login ended without a key, and the exit code for it. */
function ending(status: Ended, again: string, name: string): [string, number] {
  const retry = `Run \`${again}\` again.`;
  switch (status) {
    case "denied":
      return [
        "The login was denied in the browser, or whoever approved it is no longer an owner of the workspace. Nothing was saved.",
        NOT_APPROVED_EXIT,
      ];
    case "expired":
      return [
        `The code expired before anyone approved it. ${retry}`,
        MISTAKE_EXIT,
      ];
    case "gone":
      return [
        `The login is unknown or was already used. ${retry}`,
        MISTAKE_EXIT,
      ];
    case "lost":
      return [
        `The connection broke while the key was being sent, so a key named ${name} may have been made without reaching this computer. Revoke it on your workspace's Agents page, then run \`${again}\` again.`,
        MISTAKE_EXIT,
      ];
    default:
      return [
        `The workspace's plan has no agent keys left. Revoke one on the Agents page, or upgrade, then run \`${again}\` again.`,
        MISTAKE_EXIT,
      ];
  }
}

const NPX_FOLDER = /[/\\]_npx[/\\]/u;

/** Whether this run came through npx, so `variantgate` is not on the PATH. */
export function ranThroughNpx(io: Io): boolean {
  return NPX_FOLDER.test(io.script);
}

/**
 * The command to type next: the npx form when this run came through npx,
 * where `variantgate` is not on the PATH, and the API is the hosted one,
 * whose website serves the package.
 */
export function commandName(io: Io, apiUrl: string): string {
  return ranThroughNpx(io) && apiUrl === DEFAULT_API_URL
    ? NPX_COMMAND
    : "variantgate";
}

/** Starts a login, waits for the person to approve it, and saves the key. */
export async function login(io: Io, options: LoginOptions): Promise<number> {
  const apiUrl = apiUrlOf(io);
  const name = computerName(io, options);
  const started = await startLogin(io.fetch, apiUrl, name);
  showCode(io, started, options);
  const result = await poll(io, apiUrl, started);
  const command = commandName(io, apiUrl);
  const again = options.retry ?? `${command} login`;
  if (result.status !== "approved") {
    const [message, code] = ending(result.status, again, name);
    io.stderr(message);
    return code;
  }
  const before = await readCredentials(io).catch(() => undefined);
  const path = await saveCredentials(io, {
    api_url: apiUrl,
    key: result.secret,
    key_id: result.key_id,
    saved_at: new Date(io.now()).toISOString(),
    workspace_id: result.workspace_id,
    workspace_name: result.workspace_name,
  }).catch((error: unknown) => {
    throw new Error(
      `The agent key was made but could not be saved to ${credentialsPath(io)} (${messageOf(error)}). Revoke key ${result.key_id} on the Agents page and run \`${again}\` again`,
      { cause: error }
    );
  });
  io.stderr(
    `Connected to ${result.workspace_name}. Agent key saved to ${path}.`
  );
  if (!options.retry) {
    io.stderr(
      `Try it: ${command} ask --action test.hello --summary "First request"`
    );
  }
  if (
    before?.key_id &&
    before.key_id !== result.key_id &&
    trimmed(before.api_url) === apiUrl
  ) {
    io.stderr(
      `The key saved before (${before.key_id}) still works; revoke it on your workspace's Agents page if you no longer need it.`
    );
  }
  if (io.env.VARIANTGATE_KEY) {
    io.stderr(
      "VARIANTGATE_KEY is set, and it wins over the saved key: unset it to use the saved one."
    );
  }
  return APPROVED_EXIT;
}

/** The name the key gets: --name, or what this computer is called. */
function computerName(io: Io, { name }: LoginOptions): string {
  if (name !== undefined) {
    const given = name.trim();
    if (given === "" || [...given].length > MAX_NAME) {
      throw new UsageError(`--name must be 1 to ${MAX_NAME} characters.`);
    }
    return given;
  }
  const host = [...io.hostname().trim()].slice(0, MAX_NAME).join("");
  return host || FALLBACK_NAME;
}

function showCode(io: Io, started: StartedLogin, options: LoginOptions) {
  io.stderr(`Your code: ${started.user_code}`);
  const url = started.verification_url;
  if (url) {
    io.stderr(`Open ${url} and check the code matches.`);
    if (!options.noBrowser) {
      openBrowser(io, url);
    }
  } else {
    io.stderr(
      "Open the /connect page of your VariantGate website, sign in and type the code."
    );
  }
  io.stderr("Waiting for you to connect it… (Ctrl+C stops; the code expires)");
}

/** Opens `url` in a browser if this computer evidently has one. */
function openBrowser(io: Io, url: string) {
  const command = browserCommand(io, url);
  if (!command) {
    return;
  }
  try {
    io.launch(...command);
  } catch {
    // The link is printed; the person can open it themselves.
  }
}

function browserCommand(io: Io, url: string): [string, string[]] | undefined {
  if (!SAFE_URL.test(url)) {
    return undefined;
  }
  switch (io.platform) {
    case "darwin":
      return ["open", [url]];
    case "win32":
      return ["cmd", ["/c", "start", '""', url]];
    case "linux":
      return io.env.DISPLAY || io.env.WAYLAND_DISPLAY
        ? ["xdg-open", [url]]
        : undefined;
    default:
      return undefined;
  }
}

/** Deletes the saved key, and says where to revoke it. Does not call the API. */
export async function logout(io: Io): Promise<number> {
  const path = credentialsPath(io);
  // A file that cannot be read is still removed: that is what was asked.
  const saved = await readCredentials(io).catch(() => undefined);
  if (!(await io.files.remove(path))) {
    io.stderr(`No agent key is saved in ${path}. Nothing to do.`);
    return APPROVED_EXIT;
  }
  io.stderr(`Removed the agent key saved in ${path}.`);
  const which = saved?.key_id ? `key ${saved.key_id}` : "the key";
  io.stderr(
    `It still works until it is revoked: revoke ${which} on the Agents page of your workspace.`
  );
  return APPROVED_EXIT;
}
