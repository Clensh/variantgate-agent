/**
 * VariantGate for the Vercel AI SDK (7 and later): a `toolApproval`
 * function that sends each call of the tools you name to a person and lets
 * the tool run only on their yes.
 *
 *   toolApproval: variantgateToolApproval({ tools: ["refundOrder"] })
 *
 * Every other tool runs as before. A no, no answer in time, a paused
 * workspace or an error reaching VariantGate all deny the call, and the
 * model is told why. Only imports what runs on edge runtimes too.
 */

import { ApprovalClient } from "./client.js";
import { describe, errorMessage } from "./errors.js";
import type { Decision } from "./types.js";

/** The hosted service, used unless VARIANTGATE_API_URL says otherwise. */
const HOSTED_API = "https://api.variantgate.com";
const DEFAULT_TIMEOUT_SECONDS = 600;
const MS_PER_SECOND = 1000;
const MAX_ACTION = 200;
const MAX_SUMMARY = 500;
const MAX_INPUT = 4000;
const NOT_AS_ASKED =
  "not done: the approval changed the request, and this tool can only do what it asked";

/** The part of an AI SDK tool call this function reads. */
export interface AiSdkToolCall {
  input: unknown;
  toolCallId: string;
  toolName: string;
}

/** What the AI SDK passes to a `toolApproval` function. */
export interface AiSdkApprovalArgs {
  toolCall: AiSdkToolCall;
  /** All tools available to the model. */
  tools?: Record<string, unknown>;
}

/** An AI SDK approval status; `undefined` lets the tool run as usual. */
export type AiSdkApproval =
  | { type: "approved" }
  | { reason: string; type: "denied" }
  | undefined;

export interface VariantGateToolApprovalOptions {
  /** The agent's name in the inbox. Defaults to `ai-sdk`. */
  agent?: string;
  /** A client of your own. By default one is made from VARIANTGATE_KEY. */
  client?: ApprovalClient;
  /**
   * How long to wait for an answer. Then the request is withdrawn and the
   * call denied. Keep it inside your function's time limit. Default 600.
   */
  timeoutSeconds?: number;
  /** The tools whose calls wait for a person. */
  tools: string[];
}

function envOf(name: string): string | undefined {
  const env = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env;
  return env?.[name] || undefined;
}

function defaultClient(agent: string): ApprovalClient {
  const key = envOf("VARIANTGATE_KEY");
  if (!key) {
    throw new Error("Set VARIANTGATE_KEY to an agent key.");
  }
  const apiUrl = envOf("VARIANTGATE_API_URL") ?? HOSTED_API;
  return new ApprovalClient({ agent, apiUrl, key });
}

function denied(reason: string): AiSdkApproval {
  return { reason, type: "denied" };
}

/** The call's input as a person reads it, cut to a size the API accepts. */
function shown(input: unknown): string {
  const text = input === undefined ? "" : JSON.stringify(input);
  if (text.length <= MAX_INPUT) {
    return text;
  }
  return `${text.slice(0, MAX_INPUT)}… (${text.length - MAX_INPUT} more characters)`;
}

function summaryOf(call: AiSdkToolCall): string {
  return `${call.toolName} ${shown(call.input)}`.slice(0, MAX_SUMMARY);
}

/** Asks about one call and waits for the answer. */
async function decide(
  client: ApprovalClient,
  call: AiSdkToolCall,
  timeoutMs: number
): Promise<AiSdkApproval> {
  const asked = await client.ask({
    action: call.toolName.slice(0, MAX_ACTION),
    details: { input: shown(call.input), tool_call_id: call.toolCallId },
    summary: summaryOf(call),
  });
  const decision: Decision = await client.waitForDecision(asked, {
    timeoutMs,
  });
  if (!decision.allowed) {
    return denied(`Not approved: the request is ${describe(decision)}.`);
  }
  if (decision.changed) {
    await client
      .reportOutcome(decision.id, "failed", NOT_AS_ASKED)
      .catch(() => undefined);
    return denied(
      "Approved only with changes, so it was not run. Ask again with the changed values."
    );
  }
  return { type: "approved" };
}

/**
 * A `toolApproval` function for `generateText`, `streamText` or
 * `ToolLoopAgent`. A name in `tools` that matches none of the model's tools
 * denies every call, so a typo never lets a tool run unasked.
 */
export function variantgateToolApproval(
  options: VariantGateToolApprovalOptions
): (args: AiSdkApprovalArgs) => Promise<AiSdkApproval> {
  const gated = new Set(options.tools);
  const agent = options.agent ?? "ai-sdk";
  const timeoutMs =
    (options.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS) * MS_PER_SECOND;
  let { client } = options;
  return async ({ toolCall, tools }) => {
    const unknown = tools
      ? options.tools.filter((name) => !Object.hasOwn(tools, name))
      : [];
    if (unknown.length > 0) {
      return denied(
        `VariantGate: no tool is called ${unknown.join(", ")}. Fix the tools list; until then every call is refused.`
      );
    }
    if (!gated.has(toolCall.toolName)) {
      return;
    }
    try {
      client ??= defaultClient(agent);
      return await decide(client, toolCall, timeoutMs);
    } catch (error) {
      return denied(
        `Not run: could not ask for approval (${errorMessage(error)}).`
      );
    }
  };
}
