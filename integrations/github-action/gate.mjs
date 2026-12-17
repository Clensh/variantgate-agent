/**
 * What the action asks and how it reads the answer. Only `allowed: true` on
 * an unchanged approval lets the job go on; pending, denied, expired,
 * withdrawn, paused, a changed approval and any error all stop it.
 */

/** Seconds each call holds open while a person decides (the API's most). */
export const WAIT_SECONDS = 30;
/** A check that comes back sooner than this is followed by a short pause. */
const FAST_ANSWER_MS = 2000;
const PAUSE_MS = 5000;
const INTEGER = /^\d+$/u;

/** A problem with the step's own settings, found before anything is asked. */
export class InputError extends Error {}

const KEY_HINT = ["key: $", "{{ secrets.VARIANTGATE_KEY }}"].join("");

/** The `details` input as an object, or an empty one when it is blank. */
function detailsOf(text) {
  if (!text.trim()) {
    return {};
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new InputError(
      'details must be a JSON object, such as {"env": "prod"}',
      { cause: error }
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new InputError(
      'details must be a JSON object, such as {"env": "prod"}'
    );
  }
  return parsed;
}

/** Where the run is, from GitHub's own variables, for the person deciding. */
export function runOf(env) {
  const server = env.GITHUB_SERVER_URL || "https://github.com";
  const run = {
    actor: env.GITHUB_ACTOR,
    event: env.GITHUB_EVENT_NAME,
    job: env.GITHUB_JOB,
    ref: env.GITHUB_REF,
    repository: env.GITHUB_REPOSITORY,
    run_url:
      env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
        ? `${server}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
        : undefined,
    sha: env.GITHUB_SHA,
    workflow: env.GITHUB_WORKFLOW,
  };
  return Object.fromEntries(Object.entries(run).filter(([, v]) => v));
}

/**
 * The request to send, from the step's inputs and the run it is in.
 * @param {Record<string, string>} inputs
 * @param {Record<string, string | undefined>} env
 */
export function requestOf(inputs, env) {
  if (!inputs.key) {
    throw new InputError(
      `No agent key. Pass ${KEY_HINT}. GitHub passes no secrets to workflows started from forks, so there this step cannot ask and stops.`
    );
  }
  for (const name of ["action", "summary"]) {
    if (!inputs[name]?.trim()) {
      throw new InputError(`The ${name} input is required.`);
    }
  }
  const ttl = inputs["ttl-seconds"]?.trim();
  if (ttl && !INTEGER.test(ttl)) {
    throw new InputError("ttl-seconds must be a whole number of seconds.");
  }
  const amount = inputs.amount?.trim();
  if (amount && !inputs.currency?.trim()) {
    throw new InputError("amount needs currency, such as EUR.");
  }
  return {
    action: inputs.action.trim(),
    agent: inputs.agent?.trim() || "github-actions",
    amount: amount || undefined,
    currency: amount ? inputs.currency.trim() : undefined,
    details: { ...detailsOf(inputs.details ?? ""), github: runOf(env) },
    summary: inputs.summary.trim(),
    ttl_seconds: ttl ? Number(ttl) : undefined,
  };
}

/** Approved, but the approval waits out a window in which it can be cancelled. */
export function inCancelWindow(decision) {
  return (
    decision.status === "approved" &&
    decision.allowed !== true &&
    !decision.paused &&
    typeof decision.acts_at === "string"
  );
}

/** Whether the answer may still turn into a yes. */
export function stillOpen(decision) {
  return decision.status === "pending" || inCancelWindow(decision);
}

/** Whether the job may go on: an explicit, unchanged approval. */
export function goesAhead(decision) {
  return (
    decision.status === "approved" &&
    decision.allowed === true &&
    decision.paused === false &&
    decision.changed === false
  );
}

/** Why the job stops, in a sentence for the log. */
export function whyNot(decision) {
  if (decision.allowed === true && decision.changed === true) {
    return `A person approved only a changed version ("${decision.approved_summary}"). This step cannot change what it does, so it stops.`;
  }
  if (decision.status === "approved" && decision.paused) {
    return "Approved, but VariantGate is paused for this agent or workspace, so nothing may go ahead.";
  }
  const said = {
    approved: "Approved, but not allowed yet.",
    denied: "A person denied this request.",
    expired: "Nobody answered before the request expired.",
    pending: "Still waiting for an answer.",
    withdrawn: "The request was taken back.",
  };
  return said[decision.status] ?? `The request ended as ${decision.status}.`;
}

/**
 * Asks, then reads the request until it is decided or its cancel window ends.
 * @param {{ ask: Function, check: Function }} client
 * @param {object} request
 * @param {{ now: () => number, sleep: (ms: number) => Promise<void>,
 *   onAsked?: (decision: object) => void }} time
 */
export async function decide(client, request, time) {
  // Ask without holding the call, so the request id is logged (and can be
  // taken back on cancel) at once; the waiting happens in the checks.
  const decision = await client.ask(request, 0);
  time.onAsked?.(decision);
  return await follow(client, decision, time);
}

/** Reads the request again, one long poll at a time, until it is settled. */
async function follow(client, decision, time) {
  if (!stillOpen(decision)) {
    return decision;
  }
  const started = time.now();
  const next = await client.check(decision.id, WAIT_SECONDS);
  if (stillOpen(next) && time.now() - started < FAST_ANSWER_MS) {
    await time.sleep(PAUSE_MS);
  }
  return await follow(client, next, time);
}
