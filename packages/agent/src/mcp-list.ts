/**
 * With `--pin-tools`, what the proxy changes in the server's lines: the
 * tools of a `tools/list` result are only those a person approved
 * (`mcp-pins.ts`), the `initialize` result says the tool list can change
 * (the proxy says so once a review is approved), and the server's own
 * `notifications/tools/list_changed` hides every tool until it is listed
 * and checked again.
 */

import type { PinCheck } from "./mcp-pins.js";

/** What the client is told when it calls a tool that is not shown. */
export const NOT_SHOWN =
  "Not run: this tool is new or its definition changed since a person approved it. It stays hidden until someone in the VariantGate workspace approves the new definition in the inbox.";

/** Requests of the client whose answers the proxy changes, by JSON-RPC id. */
export interface Asked {
  initializing: Set<string>;
  listing: Set<string>;
}

type Message = Record<string, unknown>;

/** Remembers the client's requests whose answers `pinned` changes. */
export function noteAsked(message: Message, asked: Asked): void {
  const { id } = message;
  if (id === undefined || id === null) {
    return;
  }
  // The same key the relay uses: 1 and "1" are different ids.
  const key = JSON.stringify(id);
  if (message.method === "tools/list") {
    asked.listing.add(key);
  } else if (message.method === "initialize") {
    asked.initializing.add(key);
  }
}

/** `line` from the server, changed as the module comment says. */
export async function pinned(
  line: string,
  asked: Asked,
  pins: PinCheck
): Promise<string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return line;
  }
  if (!isObject(parsed)) {
    return line;
  }
  if (parsed.method === "notifications/tools/list_changed") {
    pins.forget();
    return line;
  }
  const id = JSON.stringify(parsed.id);
  const { result } = parsed;
  if ("method" in parsed || !isObject(result)) {
    return line;
  }
  if (asked.initializing.delete(id)) {
    return JSON.stringify({ ...parsed, result: listChanging(result) });
  }
  if (asked.listing.delete(id) && Array.isArray(result.tools)) {
    const tools = await pins.filter(result.tools);
    return JSON.stringify({ ...parsed, result: { ...result, tools } });
  }
  return line;
}

/** An `initialize` result that says its tool list can change. */
function listChanging(result: Message): Message {
  const capabilities = isObject(result.capabilities) ? result.capabilities : {};
  const tools = isObject(capabilities.tools) ? capabilities.tools : {};
  return {
    ...result,
    capabilities: { ...capabilities, tools: { ...tools, listChanged: true } },
  };
}

function isObject(value: unknown): value is Message {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
