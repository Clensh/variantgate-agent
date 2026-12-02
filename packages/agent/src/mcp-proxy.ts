/**
 * `variantgate mcp-proxy`: runs a stdio MCP server and stands between it and
 * the MCP client, so any client (Claude Desktop, Cursor, VS Code, Claude
 * Code) gets approval for that server's tools. Messages pass unchanged,
 * except `tools/call`, which reaches the server only when the gate lets it
 * (`mcp-gate.ts`); a call that does not pass is answered with a tool error
 * the model can read.
 *
 * The stdio transport is one JSON-RPC message per line. A line from the
 * client is parsed once and the server gets exactly what was judged, written
 * out again, so a message the proxy reads one way cannot reach the server
 * as another. A line that is not JSON is refused, never passed on.
 */

import type { Gate } from "./mcp-gate.js";
import { NOT_SHOWN, noteAsked, pinned } from "./mcp-list.js";
import type { PinCheck } from "./mcp-pins.js";

/** A running MCP server. */
export interface ServerProcess {
  /** Closes the server's stdin, which tells a stdio server to stop. */
  end: () => void;
  /** Resolves the server's exit code once it has stopped. */
  exited: Promise<number>;
  /** Lines the server prints on stdout. */
  lines: AsyncIterable<string>;
  /** Stops the server at once. */
  stop: () => void;
  /** Writes one line to the server's stdin. */
  write: (line: string) => void;
}

/** The pipes the proxy works through, so tests can stand in. */
export interface McpPipes {
  /** Lines the MCP client sends on stdin. */
  input: () => AsyncIterable<string>;
  /** Starts the server. */
  start: (command: string, args: string[]) => ServerProcess;
}

/** What the proxy needs around it. */
export interface Relay {
  gate: Pick<Gate, "nameAgent" | "rule">;
  /** With `--pin-tools`: shows only tools a person approved. */
  pins?: PinCheck;
  /** Reports how an approved call went; best effort. */
  report: (requestId: string, failed: boolean) => void;
  /** Writes one line to the MCP client. */
  send: (line: string) => void;
  server: ServerProcess;
}

type Message = Record<string, unknown>;

const PARSE_ERROR = -32_700;
const INVALID_REQUEST = -32_600;
const INVALID_PARAMS = -32_602;
/** Deeper than any real tool call; deeper ones are refused unread. */
const MAX_DEPTH = 64;

/** Relays both ways until the server stops, and resolves its exit code. */
export async function relay(
  input: AsyncIterable<string>,
  parts: Relay,
  stopAfterInputMs: number,
  wait: (ms: number) => Promise<void>
): Promise<number> {
  const { server } = parts;
  const state = new State();
  const fromServer = (async () => {
    for await (const raw of server.lines) {
      const line = parts.pins ? await pinned(raw, state, parts.pins) : raw;
      noteResponse(line, state, parts.report);
      parts.send(line);
    }
  })();
  // A server that stops ends the proxy too, so the client sees it fail.
  for await (const line of until(input, server.exited)) {
    fromClient(line, parts, state);
  }
  // The client has gone: a stdio server stops when its stdin closes, and
  // one that does not is stopped a little later.
  server.end();
  wait(stopAfterInputMs).then(() => server.stop());
  const code = await server.exited;
  await Promise.allSettled([fromServer]);
  return code;
}

/** The lines of `input` until it ends or `stopped` settles. */
function until(
  input: AsyncIterable<string>,
  stopped: Promise<unknown>
): AsyncIterable<string> {
  const lines = input[Symbol.asyncIterator]();
  const end = stopped.then(
    (): IteratorResult<string> => ({
      done: true,
      value: undefined,
    })
  );
  return {
    [Symbol.asyncIterator]: () => ({
      next: () => Promise.race([lines.next(), end]),
    }),
  };
}

/** Calls held for a decision, and calls let through, by JSON-RPC id. */
class State {
  /** Held calls the client cancelled. */
  readonly cancelled = new Set<string>();
  readonly held = new Set<string>();
  /** `initialize` and `tools/list` requests the client is waiting on. */
  readonly initializing = new Set<string>();
  readonly listing = new Set<string>();
  /** Calls let through after an approval: the request each one used. */
  readonly passed = new Map<string, string>();
}

function fromClient(line: string, parts: Relay, state: State): void {
  if (line.trim() === "") {
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    parts.send(error(null, PARSE_ERROR, "Parse error"));
    return;
  }
  if (Array.isArray(parsed)) {
    // MCP dropped batches in 2025-06-18; judging one call in a batch apart
    // from its cancels and its answer is not worth the risk.
    parts.send(error(null, INVALID_REQUEST, "Batches are not supported"));
    return;
  }
  if (!isMessage(parsed) || tooDeep(parsed)) {
    parts.send(
      error(null, INVALID_REQUEST, "Not a JSON-RPC message the proxy reads")
    );
    return;
  }
  passOn(parsed, parts, state);
}

function passOn(message: Message, parts: Relay, state: State): void {
  if (isCall(message)) {
    hold(message, parts, state);
    return;
  }
  if (parts.pins) {
    noteAsked(message, state);
  }
  if (message.method === "initialize") {
    const name = clientName(message);
    if (name) {
      parts.gate.nameAgent(name);
    }
  }
  if (message.method === "notifications/cancelled") {
    const target = idKey(paramsOf(message).requestId);
    if (state.held.has(target)) {
      // The server never saw that call, so the cancel stays here.
      state.cancelled.add(target);
      return;
    }
  }
  parts.server.write(JSON.stringify(message));
}

/** Asks the gate about one call, then sends it on or answers it. */
async function hold(message: Message, parts: Relay, state: State) {
  if (message.id === undefined || message.id === null) {
    // A call sent as a notification gets no answer, so it is dropped.
    return;
  }
  const { arguments: args = {}, name } = paramsOf(message);
  if (typeof name !== "string" || !isMessage(args)) {
    parts.send(error(message.id, INVALID_PARAMS, "Invalid tools/call params"));
    return;
  }
  if (parts.pins && !parts.pins.allows(name)) {
    parts.send(refusal(message.id, NOT_SHOWN));
    return;
  }
  const id = idKey(message.id);
  if (state.held.has(id)) {
    parts.send(
      error(message.id, INVALID_REQUEST, "A call with this id is still waiting")
    );
    return;
  }
  state.held.add(id);
  const ruling = await parts.gate.rule(
    name,
    args,
    () => !state.cancelled.has(id)
  );
  state.held.delete(id);
  if (state.cancelled.delete(id)) {
    return;
  }
  if (!ruling.pass) {
    parts.send(refusal(message.id, ruling.text));
    return;
  }
  if (ruling.requestId) {
    state.passed.set(id, ruling.requestId);
  }
  parts.server.write(JSON.stringify(message));
}

/** Reports the outcome when the answer to an approved call comes back. */
function noteResponse(
  line: string,
  state: State,
  report: Relay["report"]
): void {
  if (state.passed.size === 0) {
    return;
  }
  try {
    const parsed: unknown = JSON.parse(line);
    if (!isMessage(parsed) || "method" in parsed) {
      return;
    }
    const id = idKey(parsed.id);
    const requestId = state.passed.get(id);
    if (requestId) {
      state.passed.delete(id);
      const result = isMessage(parsed.result) ? parsed.result : {};
      report(requestId, "error" in parsed || result.isError === true);
    }
  } catch {
    // Not JSON: the client gets it as it is, and nothing is reported.
  }
}

/** Whether `value` nests deeper than MAX_DEPTH, counted without recursion. */
function tooDeep(value: unknown): boolean {
  let level: unknown[] = [value];
  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth > MAX_DEPTH) {
      return true;
    }
    level = level.flatMap((item) =>
      typeof item === "object" && item !== null ? Object.values(item) : []
    );
  }
  return false;
}

function isMessage(value: unknown): value is Message {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCall(value: unknown): boolean {
  return isMessage(value) && value.method === "tools/call";
}

function paramsOf(message: Message): Message {
  return isMessage(message.params) ? message.params : {};
}

function clientName(message: Message): string | undefined {
  const info = paramsOf(message).clientInfo;
  const name = isMessage(info) ? info.name : undefined;
  return typeof name === "string" && name.trim()
    ? name.slice(0, 100)
    : undefined;
}

/** 1 and "1" are different JSON-RPC ids. */
function idKey(id: unknown): string {
  return id === undefined ? "" : JSON.stringify(id);
}

function error(id: unknown, code: number, message: string): string {
  return JSON.stringify({ error: { code, message }, id, jsonrpc: "2.0" });
}

/** A tool error, which the model reads, rather than a protocol error. */
function refusal(id: unknown, text: string): string {
  return JSON.stringify({
    id,
    jsonrpc: "2.0",
    result: { content: [{ text, type: "text" }], isError: true },
  });
}
