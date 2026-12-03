/**
 * Which command to tell a person to type. A run through npx has no
 * `variantgate` on the PATH, so messages name the npx form instead.
 */

import type { Io } from "./cli.js";
import { DEFAULT_API_URL } from "./command.js";
import { NPX_COMMAND } from "./version.js";

const NPX_FOLDER = /[/\\]_npx[/\\]/u;
const PLAIN_LOGIN = "`variantgate login`";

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

/** `text` with `variantgate login` named as the command that works here. */
export function withLoginCommand(io: Io, apiUrl: string, text: string): string {
  return text.replaceAll(PLAIN_LOGIN, `\`${commandName(io, apiUrl)} login\``);
}
