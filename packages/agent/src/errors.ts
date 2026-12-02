import {
  describeWindow,
  describeWithdrawn,
  inCancelWindow,
  withdrawnFromWindow,
} from "./cancel-window.js";
import type { Decision } from "./types.js";

/** A short, safe description of anything thrown. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The API refused a call, or could not be reached. */
export class ApprovalApiError extends Error {
  /** The error code the API sent, such as `rate_limited`, or `network`. */
  readonly code: string;
  /** The HTTP status, or 0 when there was no response. */
  readonly status: number;

  constructor(
    message: string,
    code: string,
    status: number,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = "ApprovalApiError";
    this.code = code;
    this.status = status;
  }
}

/**
 * This agent key may not ask about the action: its owner limited it to
 * other actions, and the message says which. Nothing was stored and nobody
 * was told. Asking again will not help; a workspace owner has to widen the
 * key's scope, or the agent has to use another key.
 */
export class OutOfScopeError extends ApprovalApiError {
  /** The code the API sends for an action outside the key's scope. */
  static readonly CODE = "action_out_of_scope";

  constructor(message: string, status: number, options?: ErrorOptions) {
    super(message, OutOfScopeError.CODE, status, options);
    this.name = "OutOfScopeError";
  }
}

/**
 * A person stopped the run this request belongs to. Nothing was stored.
 * The agent must not act, and should stop asking in this run: the API
 * refuses everything the run asks from now on.
 */
export class RunStoppedError extends ApprovalApiError {
  /** The code the API sends for a request in a stopped run. */
  static readonly CODE = "run_stopped";

  constructor(message: string, status: number, options?: ErrorOptions) {
    super(message, RunStoppedError.CODE, status, options);
    this.name = "RunStoppedError";
  }
}

/**
 * The run already has a different plan, and a plan cannot be changed once
 * declared. Nothing was changed: the first plan stands, and anything off it
 * waits for a person.
 */
export class PlanLockedError extends ApprovalApiError {
  /** The code the API sends for a second, different plan. */
  static readonly CODE = "plan_locked";

  constructor(message: string, status: number, options?: ErrorOptions) {
    super(message, PlanLockedError.CODE, status, options);
    this.name = "PlanLockedError";
  }
}

/**
 * The run already says whom it works for, and that cannot be changed once
 * declared. Nothing was changed: the first lock stands, and anything that
 * names someone else waits for a person.
 */
export class OnBehalfLockedError extends ApprovalApiError {
  /** The code the API sends for a second, different lock. */
  static readonly CODE = "on_behalf_locked";

  constructor(message: string, status: number, options?: ErrorOptions) {
    super(message, OnBehalfLockedError.CODE, status, options);
    this.name = "OnBehalfLockedError";
  }
}

/**
 * The run is already a sub-agent of another run, and a link cannot be
 * changed. Nothing was changed: the first link stands.
 */
export class RunLinkedError extends ApprovalApiError {
  /** The code the API sends for a second, different parent. */
  static readonly CODE = "run_linked";

  constructor(message: string, status: number, options?: ErrorOptions) {
    super(message, RunLinkedError.CODE, status, options);
    this.name = "RunLinkedError";
  }
}

/** A request ended without permission to act. */
export class NotApprovedError extends Error {
  /** The request as it last stood. */
  readonly decision: Decision;

  constructor(decision: Decision) {
    const lead = inCancelWindow(decision) ? "Not allowed yet" : "Not approved";
    super(`${lead}: the request is ${describe(decision)}.`);
    this.name = "NotApprovedError";
    this.decision = decision;
  }
}

/** Where a request stands, in a few words. */
export function describe(decision: Decision): string {
  if (decision.pause === "run") {
    return `${decision.status}, but a person stopped this run`;
  }
  if (decision.pause === "contained") {
    return `${decision.status}, but this agent was contained after it asked, so this approval is void for good`;
  }
  if (decision.status === "approved" && decision.paused) {
    return decision.pause === "agent"
      ? "approved, but this agent is paused"
      : "approved, but every agent is paused";
  }
  if (inCancelWindow(decision)) {
    return describeWindow(decision);
  }
  if (withdrawnFromWindow(decision)) {
    return describeWithdrawn(decision);
  }
  if (decision.status === "denied" && decision.cancelled_by) {
    return `cancelled by ${decision.cancelled_by} during its cancel window`;
  }
  if (decision.status === "denied" && decision.decision_note) {
    return `denied (${decision.decision_note})`;
  }
  return decision.status;
}

/**
 * An approval that changed the request, for code that only knows how to do
 * what it asked. Nothing was done.
 */
export class ChangedApprovalError extends NotApprovedError {
  constructor(decision: Decision) {
    super(decision);
    this.message = `Approved only with changes, so nothing was done: ${approvedVersion(decision)}.`;
    this.name = "ChangedApprovalError";
  }
}

/** The version a person approved: its wording, and its amount if any. */
export function approvedVersion(decision: Decision): string {
  const wording = `"${decision.approved_summary ?? decision.summary}"`;
  return decision.approved_amount && decision.currency
    ? `${wording}, for at most ${decision.approved_amount} ${decision.currency}`
    : wording;
}
