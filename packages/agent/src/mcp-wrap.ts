/**
 * Putting the MCP servers in a client's settings file behind
 * `variantgate mcp-proxy`, and taking them out again. Only the server's
 * `command` and `args` change; everything else in its entry is kept.
 */

import { isObject, type Json } from "./setup-json.js";

/** What starts the proxy: a program and the words before `mcp-proxy`. */
export interface ProxyCommand {
  command: string;
  prefix: string[];
}

/** A server the website knows, with the tools of it that only read. */
export interface Known {
  lookOnly: string[];
  page: string;
}

/** The known server a command starts, if any. */
export type Lookup = (command: string, args: string[]) => Known | undefined;

/** What happened to one server. */
export interface Line {
  /** Set when the server now runs behind the proxy, as this name. */
  as?: string;
  known?: Known;
  name: string;
  state: "wrapped" | "unwrapped" | "present" | "remote" | "invalid" | "plain";
}

export interface Wrapped {
  changed: number;
  lines: Line[];
  servers: Json;
}

const REMOTE_TYPES = new Set(["http", "sse", "streamable-http", "ws"]);
const NAME_LENGTH = 60;
const NOT_NAME = /[^A-Za-z0-9_-]+/gu;
const LEADING = /^[^A-Za-z0-9]+/u;
const PROXY_PACKAGE = /variantgate-agent|@variantgate\/agent/u;
const PROXY_PROGRAM = /(?:^|[/\\])variantgate(?:\.cmd|\.exe)?$/iu;

function stringsOf(value: unknown): string[] | undefined {
  if (value === undefined) {
    return [];
  }
  return Array.isArray(value) && value.every((word) => typeof word === "string")
    ? value
    : undefined;
}

/** The entry's command and args, when it is a server this computer starts. */
function startOf(entry: Json): { args: string[]; command: string } | undefined {
  const args = stringsOf(entry.args);
  if (typeof entry.command !== "string" || entry.command === "" || !args) {
    return;
  }
  return { args, command: entry.command };
}

function isRemote(entry: Json): boolean {
  return (
    typeof entry.url === "string" ||
    (typeof entry.type === "string" && REMOTE_TYPES.has(entry.type))
  );
}

/** Whether the entry already starts the proxy. */
export function isProxied(command: string, args: string[]): boolean {
  const ours =
    PROXY_PROGRAM.test(command) ||
    args.some((word) => PROXY_PACKAGE.test(word));
  return ours && args.includes("mcp-proxy") && args.includes("--");
}

/** A name the proxy takes for the server, unused by the others. */
export function proxyName(key: string, taken: Set<string>): string {
  const base =
    key.replace(NOT_NAME, "-").replace(LEADING, "").slice(0, NAME_LENGTH) ||
    "server";
  let name = base;
  for (let count = 2; taken.has(name); count += 1) {
    const suffix = `-${count}`;
    name = `${base.slice(0, NAME_LENGTH - suffix.length)}${suffix}`;
  }
  taken.add(name);
  return name;
}

/** The name an entry that already runs the proxy gave it. */
function givenName(args: string[]): string | undefined {
  const at = args.indexOf("--name");
  return at === -1 ? undefined : args[at + 1];
}

/** The names the servers already behind the proxy go by. */
function takenNames(servers: Json): Set<string> {
  const taken = new Set<string>();
  for (const entry of Object.values(servers)) {
    const start = isObject(entry) ? startOf(entry) : undefined;
    if (start && isProxied(start.command, start.args)) {
      taken.add(givenName(start.args) ?? "");
    }
  }
  return taken;
}

interface Wrapping {
  lookup: Lookup;
  proxy: ProxyCommand;
  taken: Set<string>;
}

/** One server's entry behind the proxy, or as it was with the reason. */
function wrapOne(
  name: string,
  entry: unknown,
  { lookup, proxy, taken }: Wrapping
): { entry: unknown; line: Line } {
  const start = isObject(entry) ? startOf(entry) : undefined;
  if (!(isObject(entry) && start) || isRemote(entry)) {
    const remote = isObject(entry) && isRemote(entry);
    return { entry, line: { name, state: remote ? "remote" : "invalid" } };
  }
  if (isProxied(start.command, start.args)) {
    return { entry, line: { name, state: "present" } };
  }
  const as = proxyName(name, taken);
  const known = lookup(start.command, start.args);
  const looks =
    known && known.lookOnly.length > 0
      ? ["--look-only", known.lookOnly.join(",")]
      : [];
  const args = [...proxy.prefix, "mcp-proxy", "--name", as, ...looks, "--"];
  return {
    entry: {
      ...entry,
      args: [...args, start.command, ...start.args],
      command: proxy.command,
    },
    line: { as, known, name, state: "wrapped" },
  };
}

/** Every server in `servers` behind the proxy, except remote ones. */
export function wrapServers(
  servers: Json,
  proxy: ProxyCommand,
  lookup: Lookup
): Wrapped {
  const wrapping = { lookup, proxy, taken: takenNames(servers) };
  const lines: Line[] = [];
  const result: [string, unknown][] = [];
  for (const [key, entry] of Object.entries(servers)) {
    const done = wrapOne(key, entry, wrapping);
    result.push([key, done.entry]);
    lines.push(done.line);
  }
  const changed = lines.filter((line) => line.state === "wrapped").length;
  // fromEntries keeps a key such as __proto__ as a key, not a prototype.
  return { changed, lines, servers: Object.fromEntries(result) };
}

/** Every server behind the proxy back on its own command. */
export function unwrapServers(servers: Json): Wrapped {
  const lines: Line[] = [];
  const result: [string, unknown][] = [];
  for (const [key, entry] of Object.entries(servers)) {
    const start = isObject(entry) ? startOf(entry) : undefined;
    const split = start?.args.indexOf("--") ?? -1;
    const command = start?.args[split + 1];
    if (
      !(
        isObject(entry) &&
        start &&
        command &&
        isProxied(start.command, start.args)
      )
    ) {
      result.push([key, entry]);
      lines.push({ name: key, state: "plain" });
      continue;
    }
    result.push([
      key,
      { ...entry, args: start.args.slice(split + 2), command },
    ]);
    lines.push({ name: key, state: "unwrapped" });
  }
  const changed = lines.filter((line) => line.state === "unwrapped").length;
  return { changed, lines, servers: Object.fromEntries(result) };
}
