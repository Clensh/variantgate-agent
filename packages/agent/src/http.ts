/** How the API's answers become errors, for every call this package makes. */

import {
  ApprovalApiError,
  OnBehalfLockedError,
  OutOfScopeError,
  PlanLockedError,
  RunLinkedError,
  RunStoppedError,
} from "./errors.js";

/** The error for an API that could not be reached at all. */
export function unreachable(cause: unknown): ApprovalApiError {
  const message = cause instanceof Error ? cause.message : String(cause);
  return new ApprovalApiError(message, "network", 0, { cause });
}

/** The error for a refusal, from the API's error body and status. */
export function refusal(json: unknown, status: number): ApprovalApiError {
  const detail =
    typeof json === "object" && json !== null
      ? (json as { error?: { code?: string; message?: string } }).error
      : undefined;
  const message = detail?.message ?? `the API answered ${status}`;
  const code = detail?.code ?? "unknown";
  if (code === OutOfScopeError.CODE) {
    return new OutOfScopeError(message, status);
  }
  if (code === PlanLockedError.CODE) {
    return new PlanLockedError(message, status);
  }
  if (code === OnBehalfLockedError.CODE) {
    return new OnBehalfLockedError(message, status);
  }
  if (code === RunLinkedError.CODE) {
    return new RunLinkedError(message, status);
  }
  return code === RunStoppedError.CODE
    ? new RunStoppedError(message, status)
    : new ApprovalApiError(message, code, status);
}
