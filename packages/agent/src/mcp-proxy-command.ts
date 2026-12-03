/**
 * `variantgate mcp-proxy --name NAME [--look-only TOOLS] [--pin-tools] --
 * COMMAND [ARGS...]`: reads its settings, starts the MCP server and relays
 * until it stops.
 */

import type { Io } from "./cli.js";
import { clientOf } from "./client-for.js";
import { UsageError } from "./command.js";
import { withLoginCommand } from "./command-name.js";
import { apiUrlOf, findKey } from "./credentials.js";
import { Gate } from "./mcp-gate.js";
import { Pins } from "./mcp-pins.js";
import { relay } from "./mcp-proxy.js";
import { runId } from "./run.js";

/** What the options say. */
export interface ProxyValues {
  agent?: string;
  "look-only"?: string[];
  name?: string;
  "pin-tools"?: boolean;
  timeout?: string;
  wait?: string;
}

/** Under the minute most MCP clients give one tool call. */
const DEFAULT_WAIT_SECONDS = 45;
const MAX_WAIT_SECONDS = 60 * 60;
const DEFAULT_TTL_SECONDS = 15 * 60;
const MAX_TTL_SECONDS = 24 * 60 * 60;
/** How long a server may go on after the client has gone. */
const STOP_AFTER_MS = 5000;
/** How long the proxy tries to take back open requests when it stops. */
const WITHDRAW_MS = 3000;
const SERVER_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/u;
/** How often a waiting tool review is looked at. */
const PIN_POLL_MS = 15_000;
const LIST_CHANGED = JSON.stringify({
  jsonrpc: "2.0",
  method: "notifications/tools/list_changed",
});

/** Runs the proxy and resolves the server's exit code. */
export async function mcpProxy(
  io: Io,
  values: ProxyValues,
  command: string[]
): Promise<number> {
  const server = values.name ?? "";
  if (!SERVER_NAME.test(server)) {
    throw new UsageError(
      "Give the server a short name with --name, such as --name github (letters, digits, - and _)."
    );
  }
  const [program, ...args] = command;
  if (!program) {
    throw new UsageError("Give the MCP server's command after --.");
  }
  const settings = {
    lookOnly: lookOnlyOf(values["look-only"] ?? []),
    // One run per proxy: the session of the client that started it.
    run: runId(io.env.VARIANTGATE_RUN) ?? `mcp-proxy:${crypto.randomUUID()}`,
    server,
    ttlSeconds: whole(
      values.timeout,
      DEFAULT_TTL_SECONDS,
      MAX_TTL_SECONDS,
      "--timeout"
    ),
    waitSeconds: whole(
      values.wait,
      DEFAULT_WAIT_SECONDS,
      MAX_WAIT_SECONDS,
      "--wait"
    ),
  };
  if (!io.mcp) {
    throw new Error("mcp-proxy needs to run with its own stdin and stdout");
  }
  const found = await findKey(io, true);
  if ("missing" in found) {
    io.stderr(
      `variantgate mcp-proxy: ${withLoginCommand(io, apiUrlOf(io), found.missing)} Until then every tool but the look-only ones is refused.`
    );
  }
  const named = values.agent ?? io.env.VARIANTGATE_AGENT;
  const connect = async (agent: string) => clientOf(io, found, named ?? agent);
  const gate = new Gate({ ...settings, now: io.now }, connect);
  const pins = values["pin-tools"]
    ? new Pins(
        {
          onApproved: io.stdout.bind(undefined, LIST_CHANGED),
          pollMs: PIN_POLL_MS,
          run: settings.run,
          server,
          stderr: io.stderr,
          wait: io.wait,
        },
        connect
      )
    : undefined;
  io.onInterrupt?.(() => gate.withdrawAll());
  const running = io.mcp.start(program, args);
  const code = await relay(
    io.mcp.input(),
    {
      gate: {
        nameAgent: (name) => {
          gate.nameAgent(name);
          pins?.nameAgent(name);
        },
        rule: (tool, input, wanted) => gate.rule(tool, input, wanted),
      },
      pins,
      report: (id, failed) => {
        gate.report(id, failed);
      },
      send: io.stdout,
      server: running,
    },
    STOP_AFTER_MS,
    io.wait
  );
  pins?.stop();
  await Promise.race([gate.withdrawAll(), io.wait(WITHDRAW_MS)]);
  return code;
}

/** `--look-only a,b --look-only c` as one set of tool names. */
export function lookOnlyOf(given: string[]): Set<string> {
  return new Set(
    given
      .flatMap((list) => list.split(","))
      .map((name) => name.trim())
      .filter((name) => name !== "")
  );
}

function whole(
  text: string | undefined,
  fallback: number,
  most: number,
  option: string
): number {
  if (text === undefined) {
    return fallback;
  }
  const value = Number(text);
  if (!Number.isInteger(value) || value <= 0 || value > most) {
    throw new UsageError(
      `${option} must be a whole number of seconds, at most ${most}.`
    );
  }
  return value;
}
