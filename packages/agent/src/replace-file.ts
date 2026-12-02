/** Writing a file so that a half-written one never takes the place of a good one. */

import { basename, dirname, join } from "node:path";
import type { System } from "./command.js";

const PRIVATE_FOLDER = 0o700;

/**
 * Writes `text` to a new file next to `path`, readable only as `mode` says,
 * then moves it over `path`. Makes the folder, private, if it is missing.
 */
export async function replaceFile(
  system: System,
  path: string,
  text: string,
  mode: number
): Promise<void> {
  const folder = dirname(path);
  const temporary = join(folder, `.${basename(path)}.${system.now()}.tmp`);
  await system.files.makeDir(folder, PRIVATE_FOLDER);
  await system.files.write(temporary, text, mode);
  try {
    await system.files.rename(temporary, path);
  } catch (error) {
    await system.files.remove(temporary).catch(() => false);
    throw error;
  }
}
