/** A stand-in computer: files in memory, a clock that moves only when waited on. */

import type { Io } from "./cli.js";
import type { Env, Files, System } from "./command.js";

export interface FakeFiles extends Files {
  /** Folders made, with the mode asked for. */
  dirs: [string, number][];
  /** Paths that are symbolic links. */
  links: Set<string>;
  /** Every file there is, by path. */
  stored: Map<string, string>;
  /** Every file written, with the mode asked for. */
  writes: [string, number][];
}

export interface FakeSystem extends System {
  files: FakeFiles;
  /** Programs started, command first. */
  launched: string[][];
  /** Every wait, in milliseconds. */
  waits: number[];
}

/** Where the saved key is on the fake computer by default. */
export const SAVED_PATH = "/home/ada/.config/variantgate/credentials.json";

/** A fake file system holding `stored`, with `failing` refusing reads. */
export function fakeFiles(
  stored: Record<string, string> = {},
  failing = false
): FakeFiles {
  const files = new Map(Object.entries(stored));
  const dirs: [string, number][] = [];
  const writes: [string, number][] = [];
  const links = new Set<string>();
  return {
    dirs,
    isLink: (path) => Promise.resolve(links.has(path)),
    links,
    makeDir: (path, mode) => {
      dirs.push([path, mode]);
      return Promise.resolve();
    },
    read: (path) =>
      failing
        ? Promise.reject(new Error("permission denied"))
        : Promise.resolve(files.get(path)),
    remove: (path) => Promise.resolve(files.delete(path)),
    rename: (from, to) => {
      files.set(to, files.get(from) ?? "");
      files.delete(from);
      return Promise.resolve();
    },
    stored: files,
    write: (path, text, mode) => {
      if (files.has(path)) {
        return Promise.reject(new Error(`${path} exists`));
      }
      writes.push([path, mode]);
      files.set(path, text);
      return Promise.resolve();
    },
    writes,
  };
}

/** A Linux computer called ada-laptop with `env` and `files`, and no network. */
export function fakeSystem(
  env: Env = {},
  files: FakeFiles = fakeFiles()
): FakeSystem {
  let clock = Date.parse("2026-11-21T10:00:00Z");
  const launched: string[][] = [];
  const waits: number[] = [];
  return {
    env,
    fetch: () => Promise.reject(new Error("no network in this test")),
    files,
    home: "/home/ada",
    hostname: () => "ada-laptop",
    launch: (command, args) => {
      launched.push([command, ...args]);
    },
    launched,
    now: () => clock,
    platform: "linux",
    script: "/usr/local/lib/node_modules/@variantgate/agent/dist/bin.js",
    wait: (ms) => {
      waits.push(ms);
      clock += ms;
      return Promise.resolve();
    },
    waits,
  };
}

/** What a fake computer's command printed and sent. */
export interface Computer {
  calls: { body: unknown; url: string }[];
  err: string[];
  io: Io;
  out: string[];
  system: FakeSystem;
}

/**
 * An answer from the fake API: the status, a JSON body or text, and headers.
 * An `Error` as the body is a request that never reached the API.
 */
export type Reply = [number, unknown, Record<string, string>?];

/** A fake computer whose API answers `replies` in order, the last one again and again. */
export function fakeComputer(
  env: Env,
  files: FakeFiles,
  replies: Reply[] = []
): Computer {
  const system = fakeSystem(env, files);
  const calls: Computer["calls"] = [];
  system.fetch = (url, init) => {
    calls.push({ body: JSON.parse(String(init?.body)), url: String(url) });
    const [status, body, headers] = replies[
      Math.min(calls.length, replies.length) - 1
    ] ?? [500, null];
    if (body instanceof Error) {
      return Promise.reject(body);
    }
    // A string is sent as it is, as a proxy's error page would be.
    return Promise.resolve(
      typeof body === "string"
        ? new Response(body, { headers, status })
        : Response.json(body, { headers, status })
    );
  };
  const err: string[] = [];
  const out: string[] = [];
  const io: Io = {
    ...system,
    run: () => Promise.resolve(0),
    stderr: (line) => err.push(line),
    stdin: () => Promise.resolve(""),
    stdout: (line) => out.push(line),
  };
  return { calls, err, io, out, system };
}
