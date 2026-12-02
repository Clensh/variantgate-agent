#!/usr/bin/env node
import { spawn } from "node:child_process";
import { text } from "node:stream/consumers";
import { main } from "./cli.js";
import { nodeSystem } from "./node-io.js";
import { nodeMcp } from "./node-mcp.js";

/** The shell's exit codes for a process ended by each signal. */
const SIGNAL_EXITS = [
  ["SIGINT", 130],
  ["SIGTERM", 143],
] as const;
/** How long withdrawing may take once the command is told to stop. */
const CLEAN_UP_MS = 5000;
const wait = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

// A client that went away closes the pipe; that is not a crash.
process.stdout.on("error", () => undefined);

const code = await main(process.argv.slice(2), {
  ...nodeSystem(),
  mcp: nodeMcp,
  onInterrupt: (cleanUp) => {
    // An MCP client stops its servers with SIGTERM.
    for (const [signal, exit] of SIGNAL_EXITS) {
      process.once(signal, async () => {
        await Promise.race([cleanUp(), wait(CLEAN_UP_MS)]);
        process.exit(exit);
      });
    }
  },
  run: (command, args) =>
    new Promise((resolve) => {
      const child = spawn(command, args, { stdio: "inherit" });
      child.on("error", () => resolve(127));
      child.on("close", (exit) => resolve(exit ?? 1));
    }),
  stderr: (line) => process.stderr.write(`${line}\n`),
  stdin: () => text(process.stdin),
  stdout: (line) => process.stdout.write(`${line}\n`),
});
process.exitCode = code;
// A hook must end once it has answered: a request still open on the network
// would keep it running past its client's timeout, and Gemini CLI then runs
// the tool. The empty writes call back once everything before them is out.
const given = process.argv.slice(2);
const end = given.indexOf("--");
const words = end === -1 ? given : given.slice(0, end);
// mcp-proxy ends with its server, whatever timers are still set.
if (words.includes("hook") || words.includes("mcp-proxy")) {
  process.stderr.write("", () =>
    process.stdout.write("", () => process.exit(code))
  );
}
