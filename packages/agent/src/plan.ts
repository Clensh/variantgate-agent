/**
 * Run plans: a run says at its start which actions it will take, each at
 * most so many times. The plan is locked once declared, so text the agent
 * reads later cannot widen it. Anything the run asks that is off the plan
 * waits for a person whatever the rules say. A plan never approves
 * anything.
 */

import { ApprovalApiError } from "./errors.js";
import type { PlanRequest, RunPlan } from "./types.js";

const NOT_FOUND = 404;

/** The path of `run`'s plan. Throws when there is no run to plan. */
export function planPath(run: string | undefined): string {
  if (run === undefined) {
    throw new ApprovalApiError(
      "a plan belongs to a run: pass a run, or give the client one",
      "invalid_request",
      0
    );
  }
  return `/v1/runs/${encodeURIComponent(run)}/plan`;
}

/** The body the API takes: only the fields it knows. */
export function planBody(plan: PlanRequest): PlanRequest {
  return {
    goal: plan.goal,
    steps: plan.steps.map(({ action, max }) => ({ action, max })),
  };
}

/**
 * The plan (or link), or `null` when the API answers 404: the run has none,
 * or, when declaring, the server is older than run plans (or links). The run then goes on under
 * the workspace's rules alone, which is no less cautious than before.
 */
export async function planOrNull<T = RunPlan>(
  read: Promise<T>
): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof ApprovalApiError && error.status === NOT_FOUND) {
      return null;
    }
    throw error;
  }
}
