/**
 * The action an MCP tool call is asked about as: `mcp.<server>.<tool>`, the
 * same shape for every hook client.
 */

import { createHash } from "node:crypto";

/** The longest server part used as it is: a longer one is fingerprinted. */
const MAX_SERVER = 60;
/** The longest action the API takes: a longer tool part is fingerprinted. */
const MAX_ACTION = 200;
const FINGERPRINT_HEX = 12;

/** Characters `encodeURIComponent` leaves that mean something in an action. */
const LEFT_AS_IS = /[.!'()*~]/gu;

/** A name as one part of an action: no dots, no wildcards. */
export function escapePart(name: string): string {
  return encodeURIComponent(name).replace(
    LEFT_AS_IS,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

/** A short, stable stand-in for `text`, which never reveals it. */
export function fingerprint(text: string): string {
  return createHash("sha256")
    .update(text)
    .digest("hex")
    .slice(0, FINGERPRINT_HEX);
}

/**
 * The action for a tool from an MCP server, from the client's own record of
 * both names. Each part is escaped, dots and stars included, so two pairs
 * never share an action and no name reads as a wildcard. A part too long for
 * the action is fingerprinted rather than cut, so two tools never merge.
 */
export function mcpAction(server: string, tool: string): string {
  const escaped = escapePart(server);
  const serverPart =
    escaped.length > MAX_SERVER ? `long-${fingerprint(server)}` : escaped;
  const action = `mcp.${serverPart}.${escapePart(tool)}`;
  return action.length > MAX_ACTION
    ? `mcp.${serverPart}.long-${fingerprint(tool)}`
    : action;
}

/**
 * `prefix` and the escaped name as one action, or a fingerprint of a name
 * too long for an action, so two long names never merge.
 */
export function namedAction(prefix: string, name: string): string {
  const action = `${prefix}.${escapePart(name)}`;
  return action.length > MAX_ACTION
    ? `${prefix}.long-${fingerprint(name)}`
    : action;
}
