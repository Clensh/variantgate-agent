/**
 * `variantgate setup WHAT`: a coding agent's approval hook, or an MCP
 * client's servers behind the proxy.
 */

import type { Io } from "./cli.js";
import { UsageError } from "./command.js";
import { isMcpClient } from "./mcp-clients.js";
import { isTool } from "./setup-targets.js";

/** The options `setup` reads. */
export interface SetupValues {
  file?: string;
  name?: string;
  "no-browser"?: boolean;
  print?: boolean;
  undo?: boolean;
}

export const NO_TOOL =
  'Name the agent: "claude-code", "codex", "gemini", "cursor", "copilot", "cline", "opencode", "qwen-code", "kilo", "droid", "amp", "crush" or "pi".';
const NO_TARGET = `${NO_TOOL} Or name the MCP client: "claude-desktop", "vscode", or "mcp" with --file.`;

export async function setupFor(
  io: Io,
  [what, ...extra]: string[],
  values: SetupValues
): Promise<number> {
  if (extra.length > 0) {
    throw new UsageError(`Unexpected "${extra[0]}".`);
  }
  const login = { name: values.name, noBrowser: values["no-browser"] };
  if (isMcpClient(what)) {
    const { setupMcp } = await import("./setup-mcp.js");
    return setupMcp(io, what, {
      ...login,
      file: values.file,
      print: values.print,
      undo: values.undo,
    });
  }
  if (!isTool(what)) {
    throw new UsageError(NO_TARGET);
  }
  if (values.file !== undefined || values.undo) {
    throw new UsageError(
      "--file and --undo are for MCP clients: claude-desktop, vscode or mcp."
    );
  }
  const { setup } = await import("./setup.js");
  return setup(io, what, { ...login, print: values.print });
}
