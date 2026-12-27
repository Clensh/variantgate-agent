import type { parseArgs } from "node:util";
import { UsageError } from "./command.js";
import type { ApprovalRequest } from "./types.js";

export const OPTIONS = {
  action: { type: "string" },
  agent: { type: "string" },
  amount: { type: "string" },
  currency: { type: "string" },
  details: { type: "string" },
  file: { type: "string" },
  json: { type: "boolean" },
  "look-only": { multiple: true, type: "string" },
  name: { type: "string" },
  "no-browser": { type: "boolean" },
  note: { type: "string" },
  "pin-tools": { type: "boolean" },
  print: { type: "boolean" },
  run: { type: "string" },
  summary: { type: "string" },
  timeout: { type: "string" },
  undo: { type: "boolean" },
  wait: { type: "string" },
} as const;

const DEFAULT_TIMEOUT_SECONDS = 15 * 60;
export const MS_PER_SECOND = 1000;

export type Values = ReturnType<
  typeof parseArgs<{ options: typeof OPTIONS }>
>["values"];

/** The request the options describe. */
export function requestFrom(values: Values): ApprovalRequest {
  if (!(values.action && values.summary)) {
    throw new UsageError("Give both --action and --summary.");
  }
  return {
    action: values.action,
    amount: values.amount,
    currency: values.currency,
    details: values.details ? detailsFrom(values.details) : undefined,
    summary: values.summary,
  };
}

function detailsFrom(text: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new UsageError("--details must be a JSON object.", { cause: error });
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new UsageError("--details must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

export function seconds(text: string | undefined): number {
  if (text === undefined) {
    return DEFAULT_TIMEOUT_SECONDS;
  }
  const value = Number(text);
  if (!Number.isInteger(value) || value <= 0) {
    throw new UsageError("--timeout must be a whole number of seconds.");
  }
  return value;
}
