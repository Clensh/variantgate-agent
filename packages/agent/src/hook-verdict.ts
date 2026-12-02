/** What a hook tells its client about a tool call, and why. */

import { inCancelWindow, withdrawnFromWindow } from "./cancel-window.js";
import { messageOf } from "./client.js";
import {
  approvedVersion,
  describe,
  OutOfScopeError,
  RunStoppedError,
} from "./errors.js";
import type { Permission } from "./hook-answer.js";
import { RUN_STOPPED } from "./run.js";
import type { Decision } from "./types.js";

export type Verdict = [Permission, string];

/**
 * The permission when asking failed, and why. A key that may not ask about
 * this action never will, so the call is denied for every client, and so
 * is every call in a run a person stopped.
 */
export function failure(error: unknown, askable: boolean): Verdict {
  if (error instanceof RunStoppedError) {
    return ["deny", RUN_STOPPED];
  }
  if (error instanceof OutOfScopeError) {
    return [
      "deny",
      `Not allowed: ${error.message}. Only a workspace owner can change that. Do not try another way to do this.`,
    ];
  }
  return [
    askable ? "ask" : "deny",
    `Could not reach the approvals service (${messageOf(error)}).`,
  ];
}

/** The permission a decision gives this tool call, and why. */
export function verdict(decision: Decision): Verdict {
  if (inCancelWindow(decision) || withdrawnFromWindow(decision)) {
    return [
      "deny",
      `Not done: ${describe(decision)}. The cancel window outlasts how long this hook may wait. Do not try another way to do this.`,
    ];
  }
  if (!decision.allowed) {
    return [
      "deny",
      `Not approved: ${describe(decision)}. Do not try another way to do this.`,
    ];
  }
  if (decision.changed) {
    // The call is what was asked; the person approved something else.
    return [
      "deny",
      `Approved only with changes by ${decision.decided_by ?? "a person"}: ${approvedVersion(decision)}. Do not run this call as it is. Do only the approved version, which will be asked about again.`,
    ];
  }
  return ["allow", `Approved by ${decision.decided_by ?? "a person"}.`];
}
