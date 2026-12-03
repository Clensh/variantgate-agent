/** The approvals client for the key this computer has, if it has one. */

import type { Io } from "./cli.js";
import { ApprovalClient } from "./client.js";
import { withLoginCommand } from "./command-name.js";
import { apiUrlOf, findKey, type KeyLookup } from "./credentials.js";

/**
 * The client for VARIANTGATE_KEY, or else the key `variantgate login` saved.
 * With `lenient`, a saved key that cannot be read counts as none.
 */
export async function clientFor(
  io: Io,
  agent?: string,
  lenient = false
): Promise<ApprovalClient> {
  return clientOf(io, await findKey(io, lenient), agent);
}

/** The client for a key found, or the reason none was. */
export function clientOf(
  io: Io,
  found: KeyLookup,
  agent?: string
): ApprovalClient {
  if ("missing" in found) {
    // Not a mistake in the command, so no usage text: a hook's client shows
    // this line to the person, such as in Cursor's chat.
    throw new Error(withLoginCommand(io, apiUrlOf(io), found.missing));
  }
  const { apiUrl, key } = found;
  const name = agent ?? io.env.VARIANTGATE_AGENT ?? "cli";
  return io.client
    ? io.client(apiUrl, key, name)
    : new ApprovalClient({ agent: name, apiUrl, key });
}
