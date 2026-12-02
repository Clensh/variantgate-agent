/**
 * The MCP servers variantgate.com has run and sorted tool by tool, and which
 * of their tools only read. `variantgate setup` lets those tools through the
 * proxy unasked when a settings file starts one of these servers; any other
 * server asks before every call.
 */

import type { System } from "./command.js";
import type { Known, Lookup } from "./mcp-wrap.js";
import { PACKAGE_SITE } from "./version.js";

export const CATALOG_URL = `${PACKAGE_SITE}/mcp-servers/look-only.json`;
const CATALOG_MS = 5000;
const TOOL_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/u;
const RUNNERS = new Set(["npx", "bunx", "pnpx"]);

/** A runner's options: those that stand alone, and those that take a value. */
interface Grammar {
  flags: Set<string>;
  takes: Set<string>;
}

const NPX: Grammar = {
  flags: new Set(["-y", "--yes", "-q", "--quiet"]),
  takes: new Set(["-p", "--package"]),
};
const UVX: Grammar = {
  flags: new Set(["-q", "--quiet", "--offline", "--refresh", "--isolated"]),
  takes: new Set(["--from"]),
};
const DOCKER: Grammar = {
  flags: new Set([
    "-i",
    "-t",
    "-it",
    "-ti",
    "--rm",
    "--init",
    "--interactive",
    "--tty",
  ]),
  takes: new Set([
    "-e",
    "--env",
    "--env-file",
    "-v",
    "--volume",
    "--mount",
    "--name",
    "--network",
    "-w",
    "--workdir",
    "-u",
    "--user",
    "--platform",
  ]),
};
const PATH_SEPARATOR = /[/\\]/u;
const PROGRAM_SUFFIX = /\.(?:cmd|exe)$/iu;
const VERSION = /(?<=.)@[^/@]*$/u;
const PIP_VERSION = /[=<>~!]=.*$/u;
const IMAGE_DIGEST = /@sha256:.*$/u;
const IMAGE_TAG = /:[^/:]*$/u;

/**
 * The first word after the runner's options, and the values they gave; or
 * `undefined` for an option the grammar does not know, since it may take a
 * value that would be read as the package.
 */
function afterOptions(
  args: string[],
  { flags, takes }: Grammar
): { values: string[]; word?: string } | undefined {
  const values: string[] = [];
  for (let at = 0; at < args.length; at += 1) {
    const word = args[at] ?? "";
    if (!word.startsWith("-")) {
      return { values, word };
    }
    const split = word.indexOf("=");
    const name = split === -1 ? word : word.slice(0, split);
    if (split === -1 && flags.has(name)) {
      continue;
    }
    if (!takes.has(name)) {
      return;
    }
    if (split === -1) {
      at += 1;
      values.push(args[at] ?? "");
    } else {
      values.push(word.slice(split + 1));
    }
  }
  return { values };
}

/** The package a runner starts: its one package option, else its first word. */
function runnerPackage(args: string[], grammar: Grammar, valued: boolean) {
  const parsed = afterOptions(args, grammar);
  if (!parsed || parsed.values.length > 1) {
    return;
  }
  return (valued ? parsed.values[0] : undefined) ?? parsed.word;
}

function image(args: string[]): string | undefined {
  const parsed = afterOptions(args.slice(1), DOCKER);
  return parsed?.word?.replace(IMAGE_DIGEST, "").replace(IMAGE_TAG, "");
}

/** The program a command starts, without its folder or Windows suffix. */
function programOf(command: string): string {
  return (command.split(PATH_SEPARATOR).pop() ?? "")
    .replace(PROGRAM_SUFFIX, "")
    .toLowerCase();
}

/**
 * Whether a command names its package or image: through a runner, never a
 * program such as python or node that starts any server at all.
 */
function namesPackage(words: string[]): boolean {
  const [program = "", first] = words;
  const name = programOf(program);
  const container = (name === "docker" || name === "podman") && first === "run";
  return RUNNERS.has(name) || name === "uvx" || container;
}

/**
 * What a server's command runs, without its version: the npm or PyPI
 * package, the container image, or else the program itself; `undefined`
 * when the command uses options this cannot read safely.
 */
export function packageOf(command: string, args: string[]): string | undefined {
  const program = programOf(command);
  if (RUNNERS.has(program)) {
    return runnerPackage(args, NPX, true)?.replace(VERSION, "");
  }
  if (program === "uvx") {
    const name = runnerPackage(args, UVX, true);
    return name?.replace(PIP_VERSION, "").replace(VERSION, "");
  }
  if ((program === "docker" || program === "podman") && args[0] === "run") {
    return image(args);
  }
  return program || undefined;
}

function knownOf(item: unknown): [string, Known] | undefined {
  const { command, lookOnly, page } = (item ?? {}) as Record<string, unknown>;
  const words = Array.isArray(command) ? command : [];
  const looks = Array.isArray(lookOnly) ? lookOnly : [];
  const valid =
    words.length > 0 &&
    words.every((word) => typeof word === "string") &&
    looks.every((tool) => typeof tool === "string" && TOOL_NAME.test(tool)) &&
    typeof page === "string" &&
    page.startsWith(`${PACKAGE_SITE}/`) &&
    namesPackage(words as string[]);
  if (!valid) {
    return;
  }
  const [program, ...rest] = words as string[];
  const name = packageOf(program ?? "", rest);
  return name === undefined
    ? undefined
    : [name, { lookOnly: looks as string[], page: page as string }];
}

/**
 * The servers the website lists, as a lookup by package; `undefined` when
 * the list cannot be fetched or read, so every server asks about every call.
 */
export async function fetchCatalog(
  system: System
): Promise<Lookup | undefined> {
  try {
    const response = await system.fetch(CATALOG_URL, {
      signal: AbortSignal.timeout(CATALOG_MS),
    });
    const body = (await response.json()) as { servers?: unknown };
    if (!(response.ok && Array.isArray(body.servers))) {
      return;
    }
    const known = new Map<string, Known>();
    const twice = new Set<string>();
    // A bad entry is skipped and a package listed twice is dropped, so
    // those servers ask about every call; the others keep their reads.
    for (const entry of body.servers.map(knownOf)) {
      if (entry) {
        if (known.has(entry[0])) {
          twice.add(entry[0]);
        }
        known.set(...entry);
      }
    }
    for (const name of twice) {
      known.delete(name);
    }
    return (command, args) => {
      const name = packageOf(command, args);
      return name === undefined ? undefined : known.get(name);
    };
  } catch {
    // Unreachable or unreadable: every server then asks about every call.
    return undefined;
  }
}
