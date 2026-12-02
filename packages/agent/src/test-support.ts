/** A stand-in for the API: answers calls from a script and remembers them. */

import { type Io, main } from "./cli.js";
import { ApprovalClient, type ClientOptions } from "./client.js";
import type { RunOnBehalf } from "./on-behalf.js";
import type { RunLink } from "./run-link.js";
import { fakeSystem } from "./test-system.js";
import type { ToolPins } from "./tool-pins.js";
import type { Decision, RunPlan } from "./types.js";

export interface Call {
  body: Record<string, unknown> | undefined;
  method: string;
  url: string;
}

const WAIT = /[?&]wait_seconds=(?<seconds>\d+)/u;

type Answer =
  | Decision
  | RunLink
  | RunOnBehalf
  | RunPlan
  | ToolPins
  | { error: { code: string; message: string } };

export interface FakeApi {
  /** Moves the fake clock on. */
  advance: (ms: number) => void;
  calls: Call[];
  client: ApprovalClient;
}

/** A decision as the API would send it, with `fields` changed. */
export function decision(fields: Partial<Decision> = {}): Decision {
  return {
    action: "email.send",
    agent: "mail-bot",
    allowed: false,
    amount: null,
    approved_amount: null,
    approved_summary: null,
    by_rule: false,
    changed: false,
    created_at: "2026-11-13T10:00:00Z",
    currency: null,
    decided_at: null,
    decided_by: null,
    decision_note: null,
    details: {},
    expires_at: "2026-11-13T10:15:00Z",
    id: "r1",
    key_name: "mail-bot",
    outcome: null,
    outcome_note: null,
    paused: false,
    status: "pending",
    summary: "Send the invoice",
    ...fields,
  };
}

export const APPROVED = decision({
  allowed: true,
  approved_summary: "Send the invoice",
  decided_by: "ada@example.com",
  status: "approved",
});

/** An approval still in its cancel window: it goes ahead at 10:10 UTC. */
export const HELD = decision({
  ...APPROVED,
  acts_at: "2026-11-13T10:10:00Z",
  allowed: false,
  decided_at: "2026-11-13T10:00:00Z",
});

/** The same approval, cancelled by a person during its window. */
export const CANCELLED = decision({
  ...HELD,
  cancelled_at: "2026-11-13T10:05:00Z",
  cancelled_by: "bo@example.com",
  status: "denied",
});

/** The same approval, taken back by the agent during its window. */
export const WITHDRAWN = decision({
  ...HELD,
  acts_at: null,
  decided_at: "2026-11-13T10:01:00Z",
  status: "withdrawn",
});

/** An approval of a narrower version: new wording and a lower amount. */
export const APPROVED_WITH_CHANGES = decision({
  ...APPROVED,
  amount: "100.00",
  approved_amount: "60.00",
  approved_summary: "Send the invoice to Ada only",
  changed: true,
  currency: "EUR",
});

/**
 * A client whose calls get `answers` in order, with HTTP `statuses`, made
 * with `options` too.
 */
export function fakeApi(
  answers: Answer[],
  statuses: number[] = [],
  options: Partial<ClientOptions> = {}
): FakeApi {
  const calls: Call[] = [];
  let clock = Date.parse("2026-11-13T10:00:00Z");
  const send = (url: string | URL | Request, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ body, method: init?.method ?? "GET", url: String(url) });
    // A waiting check answers when its wait is over, as the API's does.
    clock += Number(WAIT.exec(String(url))?.groups?.seconds ?? 0) * 1000;
    const index = calls.length - 1;
    const answer = answers[Math.min(index, answers.length - 1)];
    const status = statuses[index] ?? ("error" in (answer ?? {}) ? 409 : 200);
    return Promise.resolve(
      new Response(JSON.stringify(answer), {
        headers: { "content-type": "application/json" },
        status,
      })
    );
  };
  const client = new ApprovalClient({
    agent: "mail-bot",
    apiUrl: "https://api.example.com/",
    fetch: send as typeof fetch,
    key: "gl_test",
    now: () => clock,
    ...options,
  });
  return {
    advance: (ms) => {
      clock += ms;
    },
    calls,
    client,
  };
}

/** The refusal the API sends for `code`. */
export function refusal(code: string): Answer {
  return { error: { code, message: `refused: ${code}` } };
}

/** The refusal, sent with a 403, for an action outside the key's scope. */
export const OUT_OF_SCOPE: Answer = {
  error: {
    code: "action_out_of_scope",
    message: "this agent key may only ask for: deploy.*, refund.create",
  },
};

/** Runs the hook on `call` against answers, and returns what it printed. */
export async function runHook(
  call: unknown,
  answers: Parameters<typeof fakeApi>[0],
  statuses: number[] = [],
  kind = "claude-code",
  env: Record<string, string | undefined> = {}
) {
  const api = fakeApi(answers, statuses);
  const out: string[] = [];
  const fake: Io = {
    ...fakeSystem({
      VARIANTGATE_API_URL: "https://api.example.com",
      VARIANTGATE_HOOK_WAIT: "20",
      VARIANTGATE_KEY: "gl_test",
      ...env,
    }),
    client: () => api.client,
    run: () => Promise.resolve(0),
    stderr: () => undefined,
    stdin: () =>
      Promise.resolve(typeof call === "string" ? call : JSON.stringify(call)),
    stdout: (line) => out.push(line),
  };
  const code = await main(["hook", kind], fake);
  return {
    api,
    code,
    output: JSON.parse(out[0] ?? "{}").hookSpecificOutput,
    printed: out,
  };
}
