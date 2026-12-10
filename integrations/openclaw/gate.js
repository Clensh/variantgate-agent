/**
 * Asks a person in VariantGate before OpenClaw runs a gated tool.
 *
 * Only an explicit, unchanged approval lets a call run. Everything else, an
 * error included, blocks it. A question nobody has answered yet stays open,
 * so the same call made again later runs once a person has approved it.
 */

import { createHash } from "node:crypto";

export const DEFAULT_TOOLS = ["exec", "process", "code_execution"];
export const DEFAULT_WAIT_SECONDS = 110;
const LONGEST_POLL_SECONDS = 30;
const OPEN_SECONDS = 900;
const MAX_SUMMARY = 300;
const MAX_DETAILS = 8000;
const MS = 1000;
const SPACES = /\s+/u;
const NOT_DONE_AS_CHANGED =
  "Not done: approved only in a changed version, which the plugin does not run.";

/** True when the setting names this tool, exactly or as a `prefix*`. */
export function gated(toolName, tools) {
  const names = Array.isArray(tools) ? tools : DEFAULT_TOOLS;
  return names.map(String).some((name) => {
    if (name.endsWith("*")) {
      return toolName.startsWith(name.slice(0, -1));
    }
    return name === toolName;
  });
}

/** The wait setting as whole seconds from 1 to 590; anything else is the default. */
export function waitSeconds(value) {
  const seconds = Math.trunc(Number(value));
  if (!Number.isFinite(seconds) || value === null || value === undefined) {
    return DEFAULT_WAIT_SECONDS;
  }
  return Math.max(1, Math.min(590, seconds));
}

function cut(text, limit) {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

function words(text) {
  return text.trim().split(SPACES).join(" ");
}

/** One line the person reads before deciding. */
export function summaryOf(toolName, params) {
  const command = params.command ?? params.cmd;
  if (toolName === "exec" && typeof command === "string" && command.trim()) {
    return cut(`Run in the shell: ${words(command)}`, MAX_SUMMARY);
  }
  const { code } = params;
  if (typeof code === "string" && code.trim()) {
    return cut(`Run code: ${code.trim().split("\n")[0]}`, MAX_SUMMARY);
  }
  if (typeof params.path === "string" && params.path.trim()) {
    return cut(`Change the file ${params.path.trim()}`, MAX_SUMMARY);
  }
  if (toolName === "process" && typeof params.action === "string") {
    return cut(`Use a running process: ${params.action}`, MAX_SUMMARY);
  }
  return cut(`Use the ${toolName} tool`, MAX_SUMMARY);
}

function stable(value) {
  if (Array.isArray(value)) {
    return value.map(stable);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort((a, b) => (a < b ? -1 : Number(a > b)))
        .map((key) => [key, stable(value[key])])
    );
  }
  return value;
}

/** The request sent to VariantGate for this call. */
export function requestOf(toolName, params) {
  const args = JSON.stringify(stable(params));
  return {
    action: `openclaw.${toolName}`,
    details: { arguments: cut(args, MAX_DETAILS), tool: toolName },
    summary: summaryOf(toolName, params),
  };
}

/** Names one exact call in one session. */
export function fingerprint(session, toolName, params) {
  const text = JSON.stringify(stable([session, toolName, params]));
  return createHash("sha256").update(text).digest("hex");
}

/** True only for an approval that may be acted on now. */
export function isAllowed(decision) {
  return (
    decision.allowed === true &&
    decision.status === "approved" &&
    decision.paused === false
  );
}

function isChanged(decision) {
  return decision.changed !== false;
}

function inCancelWindow(decision) {
  return (
    decision.status === "approved" &&
    decision.allowed !== true &&
    decision.paused !== true &&
    typeof decision.acts_at === "string"
  );
}

function undecided(decision) {
  return decision.status === "pending" || inCancelWindow(decision);
}

function waitable(decision) {
  return undecided(decision) && decision.paused === false;
}

/** Why a decided request does not let the call run. */
export function refusal(decision) {
  const who = String(decision.decided_by || "") || "a person";
  if (isAllowed(decision) && isChanged(decision)) {
    const narrower = String(decision.approved_summary || "");
    return `Blocked: ${who} approved only a changed version in VariantGate: ${narrower}. Nothing was run. Tell the user what was approved instead.`;
  }
  if (decision.paused !== false) {
    return "Blocked: VariantGate is paused for this agent or workspace. Nothing was run.";
  }
  const status = String(decision.status || "unknown");
  if (status === "denied") {
    const note = String(decision.decision_note || "");
    const said = note ? `: ${note}` : "";
    return `Blocked: ${who} denied this in VariantGate${said}. Do not run it or try another way to do the same thing.`;
  }
  return `Blocked: the request is ${status} in VariantGate, so this call may not run. Nothing was run. Ask the user before trying again.`;
}

/** The message while a person has not answered yet. */
export function waiting(requestId) {
  return `Not run yet: waiting for a person to approve this in VariantGate (request ${requestId}). Tell the user it is waiting for their approval. When they say it is approved, make exactly the same call again; any other call is asked about separately.`;
}

/** Asks about calls and remembers the questions still open. */
export class Gate {
  /**
   * @param {() => { ask: Function, check: Function, reportOutcome: Function }} clientFor
   * @param {() => number} now milliseconds
   */
  constructor(clientFor, now = Date.now) {
    this.clientFor = clientFor;
    this.now = now;
    this.open = new Map();
  }

  /** `null` when the call may run, otherwise the message that blocks it. */
  async decide(toolName, params, session, wait) {
    const key = fingerprint(session, toolName, params);
    const openId = this.take(key);
    const client = this.clientFor();
    const deadline = this.now() + wait * MS;
    const first = Math.min(wait, LONGEST_POLL_SECONDS);
    const decision =
      openId === null
        ? await client.ask(requestOf(toolName, params), first, OPEN_SECONDS)
        : await client.check(openId, first);
    const settled = await this.waitOut(client, decision, deadline);
    return await this.answer(client, key, settled);
  }

  /** Checks again, one long poll at a time, until settled or out of time. */
  async waitOut(client, decision, deadline) {
    const left = (deadline - this.now()) / MS;
    if (!waitable(decision) || left < 1) {
      return decision;
    }
    const poll = Math.min(Math.trunc(left), LONGEST_POLL_SECONDS);
    const next = await client.check(String(decision.id), poll);
    return await this.waitOut(client, next, deadline);
  }

  async answer(client, key, decision) {
    if (isAllowed(decision) && !isChanged(decision)) {
      return null;
    }
    const requestId = String(decision.id || "");
    if (decision.paused !== false) {
      return refusal(decision);
    }
    if (undecided(decision) && requestId) {
      this.open.set(key, { at: this.now(), id: requestId });
      return waiting(requestId);
    }
    if (isAllowed(decision) && requestId) {
      // Approved only as changed: say on the record that it was not done.
      await client
        .reportOutcome(requestId, "failed", NOT_DONE_AS_CHANGED)
        .catch(() => undefined);
    }
    return refusal(decision);
  }

  take(key) {
    const now = this.now();
    for (const [other, entry] of this.open) {
      if (now - entry.at > OPEN_SECONDS * MS) {
        this.open.delete(other);
      }
    }
    const found = this.open.get(key);
    this.open.delete(key);
    return found ? found.id : null;
  }
}
