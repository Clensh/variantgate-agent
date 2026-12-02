/** Running `variantgate setup` for an MCP client on a fake computer. */

import { main } from "./cli.js";
import { CATALOG_URL } from "./mcp-catalog.js";
import { INSTALLED } from "./test-setup.js";
import { type FakeFiles, fakeComputer, type Reply } from "./test-system.js";

export const DESKTOP_PATH =
  "/home/ada/.config/Claude/claude_desktop_config.json";
export const VSCODE_PATH = "/home/ada/.config/Code/User/mcp.json";
export const FILES_PAGE = "https://variantgate.com/mcp-servers/filesystem";

/** A filesystem server as its README gives it. */
export const FILES_SERVER = {
  args: ["-y", "@modelcontextprotocol/server-filesystem", "/home/ada/notes"],
  command: "npx",
};

/** The website's list: the filesystem server and two tools that read. */
export const CATALOG = {
  servers: [
    {
      command: ["npx", "-y", "@modelcontextprotocol/server-filesystem", "~/x"],
      lookOnly: ["read_text_file", "list_directory"],
      page: FILES_PAGE,
    },
  ],
};

/** The proxy in front of `server`, as the installed command starts it. */
export function proxied(name: string, server: typeof FILES_SERVER, looks = "") {
  const lookOnly = looks ? ["--look-only", looks] : [];
  return {
    args: [
      "mcp-proxy",
      "--name",
      name,
      ...lookOnly,
      "--",
      server.command,
      ...server.args,
    ],
    command: INSTALLED,
  };
}

/**
 * Runs `variantgate setup ARGS`, where the website answers with `catalog`
 * and the API with `replies`.
 */
export async function mcpSetup(
  args: string[],
  files: FakeFiles,
  options: {
    catalog?: unknown;
    duringLogin?: () => void;
    env?: Record<string, string>;
    platform?: string;
    replies?: Reply[];
    script?: string;
  } = {}
) {
  const computer = fakeComputer(
    { PATH: "/usr/local/bin", ...options.env },
    files,
    options.replies
  );
  const api = computer.io.fetch;
  const fetched: string[] = [];
  computer.io.fetch = (url, init) => {
    if (String(url) !== CATALOG_URL) {
      options.duringLogin?.();
      return api(url, init);
    }
    fetched.push(String(url));
    const body = options.catalog ?? CATALOG;
    return body instanceof Error
      ? Promise.reject(body)
      : Promise.resolve(Response.json(body));
  };
  computer.io.script = options.script ?? INSTALLED;
  computer.io.platform = options.platform ?? "linux";
  const code = await main(["setup", ...args], computer.io);
  return { ...computer, code, fetched, files };
}

/** A settings file holding `servers` under `key`. */
export function settings(servers: Record<string, unknown>, key = "mcpServers") {
  return JSON.stringify({ [key]: servers });
}
