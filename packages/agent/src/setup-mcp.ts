/**
 * `variantgate setup claude-desktop|vscode`, or `setup mcp --file PATH`:
 * connect this computer if it is not connected yet, then put every MCP
 * server the client starts behind `variantgate mcp-proxy`, so each tool call
 * that is not only a read waits for a yes. `--undo` puts them back.
 *
 * Exit codes: 0 done or nothing to do, 1 the login was denied, 2 anything else.
 */

import { resolve } from "node:path";
import type { Io } from "./cli.js";
import {
  APPROVED_EXIT,
  DEFAULT_API_URL,
  MISTAKE_EXIT,
  UsageError,
} from "./command.js";
import { commandName } from "./command-name.js";
import { apiUrlOf, credentialsPath } from "./credentials.js";
import type { LoginOptions } from "./login.js";
import { fetchCatalog } from "./mcp-catalog.js";
import {
  MCP_CLIENT_INFO,
  type McpClient,
  type McpClientName,
  proxyCommand,
} from "./mcp-clients.js";
import {
  type Line,
  unwrapServers,
  type Wrapped,
  wrapServers,
} from "./mcp-wrap.js";
import { connect, keepAndReplace } from "./setup.js";
import { isObject, type Json, settingsOf } from "./setup-json.js";

export interface McpSetupOptions extends LoginOptions {
  file?: string;
  print?: boolean;
  undo?: boolean;
}

const INBOX = "https://variantgate.com/inbox";
const BOM = /^\uFEFF/u;
const GUIDE = "https://variantgate.com/docs/integrations/mcp-proxy";

/** The servers in the file, or why there are none to change. */
function serversOf(
  text: string | undefined,
  client: McpClient
): { key: string; servers: Json; settings: Json } | string {
  if (text === undefined) {
    return `there is no such file. Add your MCP servers in ${client.name} first`;
  }
  const settings = settingsOf(text);
  if (typeof settings === "string") {
    return settings;
  }
  const key =
    client.key ??
    ["mcpServers", "servers"].find((name) => isObject(settings[name]));
  const servers = key === undefined ? undefined : settings[key];
  if (!(key && isObject(servers))) {
    return `it lists no MCP servers under "${client.key ?? "mcpServers"}"`;
  }
  return { key, servers, settings };
}

export async function setupMcp(
  io: Io,
  which: McpClientName,
  options: McpSetupOptions
): Promise<number> {
  const client = MCP_CLIENT_INFO[which];
  const path = options.file ? resolve(options.file) : client.path?.(io);
  if (!path) {
    throw new UsageError("Give the MCP settings file with --file.");
  }
  if (io.platform === "win32") {
    io.stderr(
      "setup for MCP clients does not work on Windows yet, where a desktop app cannot start npx directly. Nothing was changed."
    );
    return MISTAKE_EXIT;
  }
  const how = await howToChange(io, options.undo);
  const first = await planned(io, path, client, how);
  if (typeof first === "string" || options.print) {
    return report(io, path, first);
  }
  if (!options.undo) {
    const connected = await signIn(io, which, client, options);
    if (connected !== APPROVED_EXIT) {
      return connected;
    }
  }
  // Signing in can take minutes: start again from the file as it is now.
  const plan = await planned(io, path, client, how);
  if (typeof plan === "string") {
    return report(io, path, plan);
  }
  for (const line of plan.result.lines) {
    io.stderr(describeLine(line));
  }
  if (plan.result.changed === 0) {
    io.stderr(`Nothing to change in ${path}.`);
    return APPROVED_EXIT;
  }
  const refused = await keepAndReplace(io, path, plan.before, plan.text);
  if (refused) {
    io.stderr(`${path} was not changed: ${refused}. Use this instead:`);
    io.stdout(plan.text);
    return MISTAKE_EXIT;
  }
  io.stderr(`Changed ${path}. ${client.next}`);
  nextSteps(io, which, options);
  return APPROVED_EXIT;
}

interface Plan {
  before: string;
  result: Wrapped;
  text: string;
}

/** Prints the new file (with --print) or why there is none. */
function report(io: Io, path: string, plan: Plan | string): number {
  if (typeof plan === "string") {
    io.stderr(`${path} was not changed: ${plan}.`);
    return MISTAKE_EXIT;
  }
  io.stdout(plan.text);
  return APPROVED_EXIT;
}

/** The file at `path` as it is now, and what changing it would give. */
async function planned(
  io: Io,
  path: string,
  client: McpClient,
  how: (servers: Json) => Wrapped
): Promise<Plan | string> {
  const before = await io.files.read(path);
  const found = serversOf(before?.replace(BOM, ""), client);
  if (typeof found === "string") {
    return found;
  }
  const result = how(found.servers);
  const changed = { ...found.settings, [found.key]: result.servers };
  return {
    before: before ?? "",
    result,
    text: `${JSON.stringify(changed, null, 2)}\n`,
  };
}

/** Logs in if needed, and warns when the key is only in this shell. */
async function signIn(
  io: Io,
  which: McpClientName,
  client: McpClient,
  options: McpSetupOptions
): Promise<number> {
  const file = options.file ? ` --file ${JSON.stringify(options.file)}` : "";
  const retry = `${commandName(io, apiUrlOf(io))} setup ${which}${file}`;
  const connected = await connect(io, { ...options, retry });
  // A key only in this shell: nothing saved where the proxy will look.
  const saved = await io.files.read(credentialsPath(io));
  if (connected === APPROVED_EXIT && saved === undefined) {
    io.stderr(
      `${client.name} starts the proxy without this shell's VARIANTGATE_KEY, so every call but the look-only ones will be refused. Run \`${commandName(io, apiUrlOf(io))} login\` to save a key.`
    );
  }
  return connected;
}

/** Undoes, or wraps with the website's list of read-only tools. */
async function howToChange(
  io: Io,
  undo: boolean | undefined
): Promise<(servers: Json) => Wrapped> {
  if (undo) {
    return unwrapServers;
  }
  const catalog = await fetchCatalog(io);
  if (!catalog) {
    io.stderr(
      "Could not fetch the list of servers whose read-only tools are known, so every tool will ask."
    );
  }
  const proxy = await proxyCommand(io);
  return (servers) => wrapServers(servers, proxy, catalog ?? (() => undefined));
}

/** One server's line in the report. */
export function describeLine({ as, known, name, state }: Line): string {
  switch (state) {
    case "wrapped": {
      const renamed = as === name ? "" : ` (as "${as}")`;
      if (known && known.lookOnly.length > 0) {
        return `${name}: asks before each tool call${renamed}, except ${known.lookOnly.length} that only read (${known.page}).`;
      }
      return `${name}: asks before every tool call${renamed}. To let reads through, add --look-only with their names to its args.`;
    }
    case "unwrapped":
      return `${name}: back on its own command.`;
    case "present":
      return `${name}: already behind the proxy.`;
    case "remote":
      return `${name}: left alone, a remote server the proxy cannot stand in front of.`;
    case "plain":
      return `${name}: not behind the proxy, left alone.`;
    default:
      return `${name}: left alone, it has no command to start.`;
  }
}

function nextSteps(io: Io, which: McpClientName, options: McpSetupOptions) {
  if (options.undo) {
    return;
  }
  const inbox =
    apiUrlOf(io) === DEFAULT_API_URL ? `your inbox, ${INBOX}` : "your inbox";
  const file = options.file ? ` --file ${JSON.stringify(options.file)}` : "";
  io.stderr(
    `Each call that waits shows up in ${inbox}, as mcp.SERVER.TOOL, so rules can answer the routine ones. How it works: ${GUIDE}`
  );
  io.stderr(
    `To undo, run \`${commandName(io, apiUrlOf(io))} setup ${which}${file} --undo\`.`
  );
}
