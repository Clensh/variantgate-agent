/**
 * The key a hook uses, or, when this computer has none, a reason that says
 * how to add one with a command that works here. A hook from a plugin or
 * `setup` runs through npx, where `variantgate` is not on the PATH, so the
 * reason names the npx form, and a sign-up link counted per agent.
 */

import type { Io } from "./cli.js";
import { DEFAULT_API_URL } from "./command.js";
import { commandName } from "./command-name.js";
import { apiUrlOf, findKey, type KeyLookup, NO_KEY } from "./credentials.js";
import { PACKAGE_SITE } from "./version.js";

/** The key for a `kind` hook; a saved key that cannot be read counts as none. */
export async function hookKey(io: Io, kind: string): Promise<KeyLookup> {
  const found = await findKey(io, true);
  // A self-hosted API has its own website, so its reason stays general.
  if (!("missing" in found) || apiUrlOf(io) !== DEFAULT_API_URL) {
    return found;
  }
  return { missing: hostedReason(io, kind, found.missing) };
}

function hostedReason(io: Io, kind: string, missing: string): string {
  const login = `${commandName(io, DEFAULT_API_URL)} login`;
  const signUp = `${PACKAGE_SITE}/login?from=hook-${kind}`;
  const how = `run \`${login}\` in a terminal: it opens the browser to sign in or make a free account, then saves a key here. Or sign up at ${signUp}, make a key on the Agents page and set VARIANTGATE_KEY to it.`;
  // A key saved for another API is still a key: say so first.
  const why =
    missing === NO_KEY
      ? "No VariantGate agent key on this computer, so this call was not run."
      : `This call was not run: ${missing.startsWith(NO_KEY) ? missing.slice(NO_KEY.length).trim() : missing}`;
  return `${why} To add a key, the user can ${how}`;
}
