/**
 * The API's limits on a consequence preview, checked before a request is
 * sent. A preview is never cut to fit: a shortened diff or email would show
 * the person less than the action will do, so one that does not fit is
 * refused with the reason instead.
 */

import type { Preview, PreviewCell } from "./types.js";

/** The most addresses in each of `to`, `cc` and `bcc`. */
export const MAX_RECIPIENTS = 50;
/** The most rows a records preview shows. */
export const MAX_PREVIEW_ROWS = 50;
/** The most columns a records preview has. */
export const MAX_PREVIEW_COLUMNS = 20;

const LIMITS = {
  address: 320,
  body: 20_000,
  cell: 500,
  column: 100,
  patch: 60_000,
  plan: 10_000,
  statement: 10_000,
  subject: 500,
  title: 200,
} as const;

/** Length as the API counts it: in code points. */
const length = (text: string): number => Array.from(text).length;

function textProblem(
  field: string,
  text: string | undefined,
  max: number,
  required = false
): string | undefined {
  if (text === undefined) {
    return required ? `\`preview.${field}\` is required` : undefined;
  }
  if (typeof text !== "string") {
    return `\`preview.${field}\` must be text`;
  }
  if (required && text.trim() === "") {
    return `\`preview.${field}\` must not be empty`;
  }
  return length(text) > max
    ? `\`preview.${field}\` must be at most ${max} characters`
    : undefined;
}

function listProblem(
  field: string,
  list: readonly string[] | undefined,
  required: boolean
): string | undefined {
  const items = list ?? [];
  if (required && items.length === 0) {
    return `\`preview.${field}\` must name at least one address`;
  }
  if (items.length > MAX_RECIPIENTS) {
    return `\`preview.${field}\` may name at most ${MAX_RECIPIENTS} addresses`;
  }
  for (const item of items) {
    const problem = textProblem(field, item, LIMITS.address, true);
    if (problem) {
      return problem;
    }
  }
  return undefined;
}

function countProblem(field: string, count: number | undefined) {
  if (count === undefined) {
    return;
  }
  return Number.isSafeInteger(count) && count >= 0
    ? undefined
    : `\`preview.${field}\` must be a whole number, 0 or more`;
}

function cellProblem(cell: PreviewCell): string | undefined {
  if (typeof cell === "string") {
    return textProblem("rows", cell, LIMITS.cell);
  }
  const plain = cell === null || ["number", "boolean"].includes(typeof cell);
  return plain
    ? undefined
    : "`preview.rows` cells must be text, numbers, true/false or null";
}

function recordsProblem(
  preview: Extract<Preview, { kind: "records" }>
): string | undefined {
  const { columns, rows, total } = preview;
  if (columns.length === 0 || columns.length > MAX_PREVIEW_COLUMNS) {
    return `\`preview.columns\` must have 1 to ${MAX_PREVIEW_COLUMNS} names`;
  }
  if (rows.length > MAX_PREVIEW_ROWS) {
    return `\`preview.rows\` may show at most ${MAX_PREVIEW_ROWS} rows`;
  }
  const problems = [
    ...columns.map((name) => textProblem("columns", name, LIMITS.column, true)),
    textProblem("title", preview.title, LIMITS.title),
    countProblem("total", total),
    ...rows.map((row) =>
      row.length === columns.length
        ? row.map(cellProblem).find(Boolean)
        : "each row in `preview.rows` must have one cell per column"
    ),
  ];
  const found = problems.find(Boolean);
  if (found) {
    return found;
  }
  return total !== undefined && total < rows.length
    ? "`preview.total` must not be less than the rows shown"
    : undefined;
}

function kindProblems(preview: Preview): (string | undefined)[] {
  switch (preview.kind) {
    case "email":
      return [
        listProblem("to", preview.to, true),
        listProblem("cc", preview.cc, false),
        listProblem("bcc", preview.bcc, false),
        textProblem("subject", preview.subject, LIMITS.subject),
        textProblem("body", preview.body, LIMITS.body),
      ];
    case "diff":
      return [textProblem("patch", preview.patch, LIMITS.patch, true)];
    case "sql":
      return [
        textProblem("statement", preview.statement, LIMITS.statement, true),
        textProblem("plan", preview.plan, LIMITS.plan),
        countProblem("rows_affected", preview.rows_affected),
      ];
    case "records":
      return [recordsProblem(preview)];
    case "text":
      return [
        textProblem("title", preview.title, LIMITS.title),
        textProblem("body", preview.body, LIMITS.body, true),
      ];
    default:
      return ["`preview.kind` must be email, diff, sql, records or text"];
  }
}

/** Why the API would refuse `preview`, or `undefined` when it fits. */
export function previewProblem(preview: Preview): string | undefined {
  return kindProblems(preview).find(Boolean);
}
