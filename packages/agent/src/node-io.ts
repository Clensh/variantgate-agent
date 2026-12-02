/** The real computer, for `bin.ts`: Node's file system, network and clock. */

import { spawn } from "node:child_process";
import {
  lstat,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { homedir, hostname } from "node:os";
import type { Files, System } from "./command.js";

function isMissing(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "ENOENT";
}

const files: Files = {
  isLink: async (path) => {
    try {
      return (await lstat(path)).isSymbolicLink();
    } catch (error) {
      if (isMissing(error)) {
        return false;
      }
      throw error;
    }
  },
  makeDir: async (path, mode) => {
    await mkdir(path, { mode, recursive: true });
  },
  read: async (path): Promise<string | undefined> => {
    try {
      return await readFile(path, "utf8");
    } catch (error) {
      if (isMissing(error)) {
        return undefined;
      }
      throw error;
    }
  },
  remove: async (path) => {
    try {
      await rm(path);
      return true;
    } catch (error) {
      if (isMissing(error)) {
        return false;
      }
      throw error;
    }
  },
  rename,
  // "wx" never opens a file that is already there, nor follows a link to one.
  write: (path, text, mode) => writeFile(path, text, { flag: "wx", mode }),
};

/** Starts `command` on its own, so the CLI neither waits for it nor fails with it. */
function launch(command: string, args: string[]) {
  try {
    const child = spawn(command, args, {
      detached: true,
      stdio: "ignore",
      // `cmd /c start "" URL` must reach cmd exactly as written.
      windowsVerbatimArguments: process.platform === "win32",
    });
    child.on("error", () => undefined);
    child.unref();
  } catch {
    // No browser: the link is printed for the person to open.
  }
}

/** This computer, with `env` as the process sees it. */
export function nodeSystem(): System {
  return {
    env: process.env,
    // A plain function: some runtimes refuse `fetch` called as a method.
    fetch: (input, init) => fetch(input, init),
    files,
    home: homedir(),
    hostname,
    launch,
    now: Date.now,
    platform: process.platform,
    script: process.argv[1] ?? "",
    wait: (ms) =>
      new Promise((resolve) => {
        setTimeout(resolve, ms);
      }),
  };
}
