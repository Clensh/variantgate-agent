/**
 * What every `variantgate` command shares, and what the computer it runs on
 * gives it, so tests can stand in for the file system, the network and time.
 */

export const APPROVED_EXIT = 0;
export const NOT_APPROVED_EXIT = 1;
export const MISTAKE_EXIT = 2;
/** A person approved a changed version, which is not what was asked. */
export const CHANGED_EXIT = 3;
/** The hosted service, used unless VARIANTGATE_API_URL says otherwise. */
export const DEFAULT_API_URL = "https://api.variantgate.com";

/** A mistake in how the command was called. */
export class UsageError extends Error {}

export type Env = Record<string, string | undefined>;

/** Files on this computer. */
export interface Files {
  /** Whether `path` is a symbolic link, which a rename would replace. */
  isLink: (path: string) => Promise<boolean>;
  /** Creates `path` and the folders above it that are missing. */
  makeDir: (path: string, mode: number) => Promise<void>;
  /** The file's text, or `undefined` when there is no such file. */
  read: (path: string) => Promise<string | undefined>;
  /** Deletes the file, and says whether there was one. */
  remove: (path: string) => Promise<boolean>;
  rename: (from: string, to: string) => Promise<void>;
  /** Writes a new file, never an existing one, readable only as `mode` says. */
  write: (path: string, text: string, mode: number) => Promise<void>;
}

/** The computer the command runs on. */
export interface System {
  env: Env;
  /** Called as a plain function, never as a method of another object. */
  fetch: typeof fetch;
  files: Files;
  /** The user's home folder. */
  home: string;
  hostname: () => string;
  /** Starts a program without waiting for it; any failure is ignored. */
  launch: (command: string, args: string[]) => void;
  now: () => number;
  platform: string;
  /** The path of the script that was started, which says how it was installed. */
  script: string;
  wait: (ms: number) => Promise<void>;
}
