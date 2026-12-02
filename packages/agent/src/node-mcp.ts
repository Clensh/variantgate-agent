/** The real pipes for `variantgate mcp-proxy`: this process's stdin and a child server. */

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { McpPipes, ServerProcess } from "./mcp-proxy.js";

/** Exit code for a server that could not be started, as a shell gives it. */
const NOT_STARTED = 127;
/** How long a server has to stop after SIGTERM before it is killed. */
const KILL_AFTER_MS = 3000;

/** This process's environment without the agent key, which the server must not get. */
function serverEnv(): NodeJS.ProcessEnv {
  const { VARIANTGATE_KEY: _key, ...rest } = process.env;
  return rest;
}

function start(command: string, args: string[]): ServerProcess {
  // stderr stays the client's: MCP clients show a server's stderr as its log.
  const child = spawn(command, args, {
    env: serverEnv(),
    stdio: ["pipe", "pipe", "inherit"],
  });
  const exited = new Promise<number>((resolve) => {
    child.on("error", (error) => {
      process.stderr.write(`variantgate mcp-proxy: ${error.message}\n`);
      resolve(NOT_STARTED);
    });
    child.on("close", (code) => resolve(code ?? 1));
  });
  // A server that stopped reading must not crash the proxy.
  child.stdin.on("error", () => undefined);
  return {
    end: () => child.stdin.end(),
    exited,
    lines: createInterface({
      crlfDelay: Number.POSITIVE_INFINITY,
      input: child.stdout,
    }),
    stop: () => {
      child.kill();
      setTimeout(() => child.kill("SIGKILL"), KILL_AFTER_MS).unref();
    },
    write: (line) => {
      child.stdin.write(`${line}\n`);
    },
  };
}

export const nodeMcp: McpPipes = {
  input: () =>
    createInterface({
      crlfDelay: Number.POSITIVE_INFINITY,
      input: process.stdin,
    }),
  start,
};
