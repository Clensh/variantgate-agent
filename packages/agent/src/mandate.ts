/**
 * Mandates: ask once, up front, for a bounded run of one action.
 *
 * "Up to 10 refunds, each at most EUR 40, EUR 200 in all, for the next hour,
 * in this run." Only a workspace owner can grant it. The request that asks
 * never has `allowed` true: each step is still asked for with `ask` or
 * `guard`, in the same run, and the grant answers it until its uses, total
 * or time run out. After that, steps wait for a person as usual.
 */

import type { ApprovalClient, WaitOptions } from "./client.js";
import type { Decision, MandateAnswer, MandateRequest } from "./types.js";

/** The longest one call is held open while waiting, as the API allows. */
const HOLD_SECONDS = 30;

/**
 * Asks for a mandate in the request's run (or the client's), and waits
 * until it is decided or `timeoutMs` is up. A request still pending then is
 * withdrawn. The API refuses a mandate with no run, with a `*` in its
 * action, or with a total below one step's amount.
 */
export async function askForMandate(
  client: ApprovalClient,
  request: MandateRequest,
  options: WaitOptions = {}
): Promise<MandateAnswer> {
  const { minutes, total, totalCurrency, uses, ...step } = request;
  const currency =
    total === undefined ? undefined : (totalCurrency ?? step.currency);
  const asked = await client.ask(
    { ...step, mandate: { currency, minutes, total, uses } },
    HOLD_SECONDS
  );
  const decided = await client.waitForDecision(asked, options);
  return { granted: isGranted(decided), request: decided };
}

/** Whether a mandate request was granted by an owner. */
export function isGranted(decision: Decision): boolean {
  return decision.status === "approved" && decision.mandate?.granted === true;
}
