/**
 * The agent key `variantgate login` saves, and which key a command uses:
 * VARIANTGATE_KEY first, then the saved one, but only for the API it was
 * made by. The file is readable only by its owner, and the key is never
 * printed.
 */

import { join } from "node:path";
import { messageOf } from "./client.js";
import { DEFAULT_API_URL, type System } from "./command.js";
import { replaceFile } from "./replace-file.js";

/** What `variantgate login` saves. */
export interface Credentials {
  api_url: string;
  key: string;
  key_id: string;
  saved_at: string;
  workspace_id: string;
  workspace_name: string;
}

/** The key a command uses, and where it sends it; or why there is none. */
export type KeyLookup = { apiUrl: string; key: string } | { missing: string };

const FILE_NAME = "credentials.json";
const FOLDER_NAME = "variantgate";
const PRIVATE_FILE = 0o600;
const TRAILING_SLASHES = /\/+$/u;

/** Why there is no key, and the two ways to add one. */
export const NO_KEY =
  "Set VARIANTGATE_KEY to an agent key, or run `variantgate login`.";

/** A saved key that is there but cannot be used. */
export class CredentialsError extends Error {}

/** Where the key is saved on this computer. */
export function credentialsPath(system: System): string {
  const { env } = system;
  if (env.VARIANTGATE_CONFIG_DIR) {
    return join(env.VARIANTGATE_CONFIG_DIR, FILE_NAME);
  }
  if (env.XDG_CONFIG_HOME) {
    return join(env.XDG_CONFIG_HOME, FOLDER_NAME, FILE_NAME);
  }
  if (system.platform === "win32") {
    const roaming = env.APPDATA ?? join(system.home, "AppData", "Roaming");
    return join(roaming, FOLDER_NAME, FILE_NAME);
  }
  return join(system.home, ".config", FOLDER_NAME, FILE_NAME);
}

/** The API address in effect: VARIANTGATE_API_URL, or the hosted service. */
export function apiUrlOf(system: System): string {
  return trimmed(system.env.VARIANTGATE_API_URL || DEFAULT_API_URL);
}

/** The address without a trailing slash, as it is compared and saved. */
export function trimmed(url: string): string {
  return url.replace(TRAILING_SLASHES, "");
}

/**
 * The saved key, or `undefined` when none is saved. Throws a
 * `CredentialsError` for a file that cannot be read or is not one we wrote.
 */
export async function readCredentials(
  system: System
): Promise<Credentials | undefined> {
  const path = credentialsPath(system);
  let text: string | undefined;
  let parsed: unknown;
  try {
    text = await system.files.read(path);
    parsed = text === undefined ? undefined : JSON.parse(text);
  } catch (error) {
    throw unusable(path, messageOf(error), error);
  }
  if (text === undefined) {
    return undefined;
  }
  if (!isCredentials(parsed)) {
    throw unusable(path, "it holds no agent key");
  }
  return parsed;
}

function unusable(path: string, why: string, cause?: unknown) {
  return new CredentialsError(
    `The key saved in ${path} cannot be used (${why}). Run \`variantgate login\` again.`,
    { cause }
  );
}

function isCredentials(value: unknown): value is Credentials {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { api_url: apiUrl, key } = value as Partial<Credentials>;
  return typeof apiUrl === "string" && typeof key === "string" && key !== "";
}

/**
 * Saves the key, readable only by this user: written to a new private file
 * next to the old one, then moved over it, so it is never readable by others
 * and a half-written file never replaces a good one. Resolves the path.
 */
export async function saveCredentials(
  system: System,
  credentials: Credentials
): Promise<string> {
  const path = credentialsPath(system);
  const text = `${JSON.stringify(credentials, null, 2)}\n`;
  await replaceFile(system, path, text, PRIVATE_FILE);
  return path;
}

/**
 * The key a command uses. VARIANTGATE_KEY wins. A saved key is used only
 * for the API that made it. With `lenient`, as for the hooks, a saved key
 * that cannot be used counts as none; otherwise it is an error.
 */
export async function findKey(
  system: System,
  lenient: boolean
): Promise<KeyLookup> {
  const { env } = system;
  if (env.VARIANTGATE_KEY) {
    return { apiUrl: apiUrlOf(system), key: env.VARIANTGATE_KEY };
  }
  const saved = await readCredentials(system).catch((error: unknown) => {
    if (lenient) {
      return;
    }
    throw error;
  });
  if (!saved) {
    return { missing: NO_KEY };
  }
  const savedUrl = trimmed(saved.api_url);
  if (env.VARIANTGATE_API_URL && apiUrlOf(system) !== savedUrl) {
    return {
      missing: `${NO_KEY} The saved key is for ${savedUrl}, not VARIANTGATE_API_URL (${apiUrlOf(system)}).`,
    };
  }
  return { apiUrl: savedUrl, key: saved.key };
}
