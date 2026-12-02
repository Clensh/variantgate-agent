/**
 * Guarding an action: ask, wait for the answer, run the action only on an
 * approval, and report how it went.
 */

import type { ApprovalClient, GuardOptions } from "./client.js";
import {
  ChangedApprovalError,
  errorMessage,
  NotApprovedError,
} from "./errors.js";
import type { ApprovalRequest, Decision } from "./types.js";

/** The longest one call is held open while waiting, as the API allows. */
const HOLD_SECONDS = 30;

/** The outcome note for an approval with changes nobody acted on. */
const NOT_DONE_AS_CHANGED =
  "not done: the approval changed the request, and this agent can only do what it asked";

/** What `ApprovalClient.guard` does; see there. */
export async function guardAction<T>(
  client: ApprovalClient,
  request: ApprovalRequest,
  act: (decision: Decision) => Promise<T>,
  options: GuardOptions
): Promise<T> {
  const asked = await client.ask(request, HOLD_SECONDS);
  const decision = await client.waitForDecision(asked, options);
  if (!decision.allowed) {
    throw new NotApprovedError(decision);
  }
  if (decision.changed && !options.acceptChanges) {
    await client.reportOutcome(decision.id, "failed", NOT_DONE_AS_CHANGED);
    throw new ChangedApprovalError(decision);
  }
  let result: T;
  try {
    result = await act(decision);
  } catch (error) {
    await client
      .reportOutcome(decision.id, "failed", errorMessage(error))
      .catch(() => undefined);
    throw error;
  }
  const note = typeof result === "string" ? result : undefined;
  await client.reportOutcome(decision.id, "succeeded", note);
  return result;
}
