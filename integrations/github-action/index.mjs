/**
 * The action's entry point: asks a person in VariantGate and fails the step
 * unless they approve. It needs Node only, which every runner has.
 *
 * The log and job summary never show who decided: in a public repository
 * anyone can read them, and the API names the person by email.
 */

import { appendFileSync } from "node:fs";
import { ApiError, Client } from "./client.mjs";
import { decide, goesAhead, InputError, requestOf, whyNot } from "./gate.mjs";

const DEFAULT_API = "https://api.variantgate.com";
const INBOX_URL = "https://variantgate.com/inbox";
const INPUTS = [
  "key",
  "action",
  "summary",
  "details",
  "agent",
  "ttl-seconds",
  "amount",
  "currency",
  "api-url",
];
const NEWLINES = /\r?\n/gu;

/** The step's inputs, as GitHub passes them: `INPUT_` and the name in capitals. */
export function inputsOf(env) {
  return Object.fromEntries(
    INPUTS.map((name) => [name, env[`INPUT_${name.toUpperCase()}`] ?? ""])
  );
}

/** Appends `name=value` lines to one of GitHub's files, when it gave one. */
function writeTo(file, lines) {
  if (file) {
    appendFileSync(file, `${lines.join("\n")}\n`);
  }
}

/** Sets the step's outputs. */
export function setOutputs(env, decision) {
  const clean = (value) => String(value ?? "").replace(NEWLINES, " ");
  writeTo(env.GITHUB_OUTPUT, [
    `request-id=${clean(decision.id)}`,
    `status=${clean(decision.status)}`,
    `allowed=${goesAhead(decision)}`,
    `approved-summary=${clean(decision.approved_summary)}`,
  ]);
}

/** A short table in the run's summary page. */
function summarize(env, request, decision, verdict) {
  writeTo(env.GITHUB_STEP_SUMMARY, [
    "### VariantGate approval",
    "",
    "| Action | Summary | Answer | Request |",
    "| --- | --- | --- | --- |",
    `| \`${request.action}\` | ${request.summary.replaceAll("|", "\\|")} | ${verdict} | \`${decision.id}\` |`,
  ]);
}

/**
 * Runs the step and returns its exit code.
 * @param {Record<string, string | undefined>} env
 * @param {{ log: (line: string) => void, fetch?: typeof fetch,
 *   now?: () => number, sleep?: (ms: number) => Promise<void>,
 *   onAsked?: (client: Client, id: string) => void }} io
 */
export async function run(env, io) {
  const inputs = inputsOf(env);
  let request;
  try {
    request = requestOf(inputs, env);
  } catch (error) {
    io.log(`::error::${error.message}`);
    return 1;
  }
  io.log(`::add-mask::${inputs.key}`);
  const sleep =
    io.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
  const client = new Client({
    apiUrl: inputs["api-url"] || DEFAULT_API,
    fetch: io.fetch,
    key: inputs.key,
    sleep,
  });
  try {
    const decision = await decide(client, request, {
      now: io.now ?? Date.now,
      onAsked: (asked) => {
        io.log(
          `Asked for approval of ${request.action} (request ${asked.id}). Waiting for an answer in ${INBOX_URL}`
        );
        io.onAsked?.(client, asked.id);
      },
      sleep,
    });
    setOutputs(env, decision);
    if (goesAhead(decision)) {
      io.log(`Approved: ${decision.approved_summary ?? request.summary}`);
      summarize(env, request, decision, "approved");
      return 0;
    }
    io.log(`::error::Not approved. ${whyNot(decision)}`);
    summarize(env, request, decision, decision.status);
    return 1;
  } catch (error) {
    const said = error instanceof ApiError || error instanceof InputError;
    io.log(`::error::Nothing was approved: ${said ? error.message : error}`);
    return 1;
  }
}

/** Takes the open request back when the job is cancelled, then exits. */
function withdrawOnCancel() {
  let open = null;
  const stop = async () => {
    if (open) {
      await open.client.withdraw(open.id).catch(() => undefined);
      console.log(`Cancelled: request ${open.id} was taken back.`);
    }
    process.exit(1);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  return (client, id) => {
    open = { client, id };
  };
}

if (import.meta.main) {
  process.exitCode = await run(process.env, {
    log: (line) => console.log(line),
    onAsked: withdrawOnCancel(),
  });
}
