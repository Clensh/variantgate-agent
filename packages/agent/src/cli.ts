/**
 * The `variantgate` command: ask a person from a shell script, a CI job or a
 * hook, and let the exit code say whether to go on.
 *
 * Exit codes: 0 approved, 1 not approved, 2 a mistake or an unreachable API,
 * 3 approved only with changes.
 */

import { parseArgs } from "node:util";
import { inCancelWindow } from "./cancel-window.js";
import {
  MS_PER_SECOND,
  OPTIONS,
  requestFrom,
  seconds,
  type Values,
} from "./cli-options.js";
import { type ApprovalClient, messageOf } from "./client.js";
import { clientFor, clientOf } from "./client-for.js";
import {
  APPROVED_EXIT,
  CHANGED_EXIT,
  MISTAKE_EXIT,
  NOT_APPROVED_EXIT,
  type System,
  UsageError,
} from "./command.js";
import { apiUrlOf } from "./credentials.js";
import { approvedVersion, describe, RunStoppedError } from "./errors.js";
import type { Host } from "./hook.js";
import { printable } from "./hook-answer.js";
import { hookKey } from "./hook-no-key.js";
import { isHookClient } from "./hook-request.js";
import type { McpPipes } from "./mcp-proxy.js";
import type { Decision, Outcome } from "./types.js";
import { USAGE } from "./usage.js";

/** Everything the command touches outside itself, so tests can stand in. */
export interface Io extends System {
  /** Builds the client; replaced in tests. */
  client?: (apiUrl: string, key: string, agent: string) => ApprovalClient;
  /** Line by line stdin and a way to start a server, for `mcp-proxy`. */
  mcp?: McpPipes;
  /** Runs `cleanUp` if the command is interrupted, such as by Ctrl+C. */
  onInterrupt?: (cleanUp: () => Promise<unknown>) => void;
  /** Runs a command with the terminal attached and resolves its exit code. */
  run: (command: string, args: string[]) => Promise<number>;
  stderr: (line: string) => void;
  stdin: () => Promise<string>;
  stdout: (line: string) => void;
}

/** Runs the command and resolves the exit code. */
export async function main(argv: string[], io: Io): Promise<number> {
  try {
    return await dispatch(argv, io);
  } catch (error) {
    if (error instanceof RunStoppedError) {
      io.stderr(`Not approved: ${error.message}. Do not retry in this run.`);
      return NOT_APPROVED_EXIT;
    }
    io.stderr(
      error instanceof UsageError
        ? `${error.message}\n\n${USAGE}`
        : `variantgate: ${messageOf(error)}`
    );
    return MISTAKE_EXIT;
  }
}

function dispatch(argv: string[], io: Io): Promise<number> {
  if (argv.length === 1 && ["--help", "-h", "help"].includes(argv[0] ?? "")) {
    io.stdout(USAGE);
    return Promise.resolve(APPROVED_EXIT);
  }
  const split = argv.indexOf("--");
  const own = split === -1 ? argv : argv.slice(0, split);
  const command = split === -1 ? [] : argv.slice(split + 1);
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    args: own,
    options: OPTIONS,
  });
  const [verb, ...rest] = positionals;
  switch (verb) {
    case "demo":
      if (argv.length !== 1) {
        throw new UsageError("demo takes no arguments.");
      }
      return ask(
        io,
        {
          action: "demo.node.greet",
          summary: "Print Hello from VariantGate! in this terminal",
          timeout: "120",
        },
        "demo"
      );
    case "ask":
      return ask(io, values, null);
    case "run":
      return ask(io, values, command);
    case "withdraw":
      return withdraw(io, rest);
    case "outcome":
      return outcome(io, rest, values.note);
    case "hook":
      return hook(io, rest);
    case "mcp-proxy":
      return import("./mcp-proxy-command.js").then(({ mcpProxy }) =>
        mcpProxy(io, values, command)
      );
    case "setup":
      return import("./setup-command.js").then(({ setupFor }) =>
        setupFor(io, rest, values)
      );
    case "login":
    case "logout":
      return account(io, verb, rest, values);
    default:
      throw new UsageError(
        verb ? `Unknown command "${verb}".` : "No command given."
      );
  }
}

/** Asks, waits, and either reports the answer or runs `command` on a yes. */
async function ask(
  io: Io,
  values: Values,
  command: string[] | "demo" | null
): Promise<number> {
  if (command?.length === 0) {
    throw new UsageError("Give the command to run after --.");
  }
  const run = values.run ?? io.env.VARIANTGATE_RUN;
  const request = { ...requestFrom(values), run };
  const timeoutMs = seconds(values.timeout) * MS_PER_SECOND;
  const client = await clientFor(io, values.agent);
  // Ask without waiting, so an interrupt can withdraw from the first second.
  const asked = await client.ask(request);
  io.stderr(`Asked for approval (request ${asked.id}). Waiting for a person…`);
  // Nobody should approve a request the command has stopped waiting for.
  io.onInterrupt?.(() => client.withdraw(asked.id).catch(() => undefined));
  const decision = await client.waitForDecision(asked, { timeoutMs });
  if (values.json) {
    io.stdout(JSON.stringify(decision));
  }
  if (!decision.allowed) {
    const lead = inCancelWindow(decision) ? "Not allowed yet" : "Not approved";
    io.stderr(`${lead}: ${describe(decision)}.`);
    return NOT_APPROVED_EXIT;
  }
  const by = decision.decided_by ?? "a person";
  if (decision.changed) {
    return approvedWithChanges(io, client, decision, by, command);
  }
  io.stderr(`Approved by ${by}.`);
  return command ? runApproved(io, client, decision, command) : APPROVED_EXIT;
}

/**
 * Says what was approved instead of what was asked. A command stands for
 * what was asked, so it is never run; the record shows it was not done.
 */
async function approvedWithChanges(
  io: Io,
  client: ApprovalClient,
  decision: Decision,
  by: string,
  command: string[] | "demo" | null
): Promise<number> {
  io.stderr(
    `Approved with changes by ${by}. Do only this, not what was asked: ${approvedVersion(decision)}.`
  );
  if (command) {
    io.stderr("The command was not run, because it is what was asked.");
    await client.reportOutcome(
      decision.id,
      "failed",
      "not run: the approval changed the request"
    );
  }
  return CHANGED_EXIT;
}

/** Runs the approved command and reports how it went. */
async function runApproved(
  io: Io,
  client: ApprovalClient,
  decision: Decision,
  command: string[] | "demo"
): Promise<number> {
  if (command === "demo") {
    io.stdout("Hello from VariantGate!");
    await client.reportOutcome(
      decision.id,
      "succeeded",
      "Printed the greeting"
    );
    return APPROVED_EXIT;
  }
  const [program, ...args] = command;
  const code = await io.run(program ?? "", args);
  const result: Outcome = code === 0 ? "succeeded" : "failed";
  await client.reportOutcome(decision.id, result, `exit code ${code}`);
  return code;
}

async function withdraw(io: Io, [id]: string[]): Promise<number> {
  if (!id) {
    throw new UsageError("Give the id of the request to withdraw.");
  }
  const decision = await (await clientFor(io)).withdraw(id);
  io.stderr(`Request ${decision.id} is ${decision.status}.`);
  return APPROVED_EXIT;
}

async function outcome(
  io: Io,
  [id, result]: string[],
  note?: string
): Promise<number> {
  if (!(id && (result === "succeeded" || result === "failed"))) {
    throw new UsageError("Give the request id and succeeded or failed.");
  }
  await (await clientFor(io)).reportOutcome(id, result, note);
  io.stderr(`Reported that request ${id} ${result}.`);
  return APPROVED_EXIT;
}

async function hook(io: Io, [kind]: string[]): Promise<number> {
  if (!isHookClient(kind)) {
    const { NO_TOOL } = await import("./setup-command.js");
    throw new UsageError(NO_TOOL);
  }
  const { toolHook } = await import("./hook.js");
  const agent = io.env.VARIANTGATE_AGENT ?? kind;
  const found = await hookKey(io, kind);
  const apiUrl = "missing" in found ? apiUrlOf(io) : found.apiUrl;
  // Cursor and Copilot CLI run Claude Code's hooks too: their calls are
  // named for them.
  const connect = async (host: Host | undefined) =>
    clientOf(io, found, host ? (io.env.VARIANTGATE_AGENT ?? host) : agent);
  if (!["cline", "opencode", "kilo", "amp", "pi", "copilot"].includes(kind)) {
    return toolHook(io, connect, kind, apiUrl);
  }
  // Cline runs a call whose hook fails, and the OpenCode plugin (Kilo's,
  // Amp's and Pi's too) reads only an answer, so any failure is printed as a no.
  // Copilot CLI blocks a failed hook too, but tells the model only its exit
  // code: a printed no carries the reason, such as how to add a key.
  return toolHook(io, connect, kind, apiUrl).catch((error: unknown) => {
    io.stdout(JSON.stringify(printable(kind, false, "deny", messageOf(error))));
    return APPROVED_EXIT;
  });
}

async function account(io: Io, verb: string, extra: string[], values: Values) {
  if (extra.length > 0) {
    throw new UsageError(`Unexpected "${extra[0]}". Quote a name with spaces.`);
  }
  const { login, logout } = await import("./login.js");
  return verb === "logout"
    ? logout(io)
    : login(io, { name: values.name, noBrowser: values["no-browser"] });
}
