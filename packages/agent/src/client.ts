import { inCancelWindow, keptWindow, windowEnds } from "./cancel-window.js";
import type {
  ClientOptions,
  GuardOptions,
  WaitOptions,
} from "./client-options.js";
import { ApprovalApiError, errorMessage } from "./errors.js";
import { guardAction } from "./guard.js";
import { refusal, unreachable } from "./http.js";
import { askForMandate } from "./mandate.js";
import {
  type OnBehalfRequest,
  onBehalfBody,
  onBehalfPath,
  type RunOnBehalf,
} from "./on-behalf.js";
import { planBody, planOrNull, planPath } from "./plan.js";
import { previewProblem } from "./preview-limits.js";
import { runId } from "./run.js";
import { linkBody, linkPath, type RunLink } from "./run-link.js";
import type { ToolPins } from "./tool-pins.js";
import type {
  ApprovalRequest,
  Decision,
  MandateAnswer,
  MandateRequest,
  Outcome,
  PlanRequest,
  RunPlan,
} from "./types.js";

export type {
  ClientOptions,
  GuardOptions,
  WaitOptions,
} from "./client-options.js";
export type { OnBehalfRequest, RunOnBehalf } from "./on-behalf.js";
export type { RunLink } from "./run-link.js";

const TRAILING_SLASHES = /\/+$/u;

/** The longest the API holds one call open while waiting for a decision. */
export const MAX_WAIT_SECONDS = 30;
const MS_PER_SECOND = 1000;

/** A client for one agent key. */
export class ApprovalClient {
  private readonly apiUrl: string;
  private readonly key: string;
  private readonly agent: string;
  private readonly send: typeof fetch;
  private readonly now: () => number;
  private readonly run: string | undefined;

  constructor(options: ClientOptions) {
    this.apiUrl = options.apiUrl.replace(TRAILING_SLASHES, "");
    this.key = options.key;
    this.agent = options.agent ?? "agent";
    // Called as a plain function: Cloudflare Workers refuse a `fetch` called
    // as a method of another object ("Illegal invocation").
    const send = options.fetch;
    this.send = (input, init) => (send ?? fetch)(input, init);
    this.now = options.now ?? Date.now;
    this.run = runId(options.run);
  }

  /**
   * Asks for approval. With `waitSeconds`, waits that long for a decision.
   * Throws `RunStoppedError` when a person stopped the request's run, and
   * an `ApprovalApiError` (`invalid_request`) without calling the API when
   * `preview` does not fit the API's limits.
   */
  ask(request: ApprovalRequest, waitSeconds = 0): Promise<Decision> {
    const problem = request.preview && previewProblem(request.preview);
    if (problem) {
      return Promise.reject(
        new ApprovalApiError(problem, "invalid_request", 422)
      );
    }
    return this.call("POST", "/v1/requests", {
      action: request.action,
      agent: request.agent ?? this.agent,
      amount: request.amount,
      currency: request.currency,
      details: request.details,
      mandate: request.mandate,
      preview: request.preview,
      // Left out when there is none: the API refuses fields it does not know.
      run: runId(request.run) ?? this.run,
      sources: request.sources,
      summary: request.summary,
      ttl_seconds: request.ttlSeconds,
      wait_seconds: waitSeconds,
    });
  }

  /**
   * Asks up front for a bounded run of one action, and waits until an
   * owner decides. See `askForMandate`.
   */
  requestMandate(
    request: MandateRequest,
    options: WaitOptions = {}
  ): Promise<MandateAnswer> {
    return askForMandate(this, request, options);
  }

  /**
   * Declares what the run (`run`, or the client's) will do, before it reads
   * anything from outside. Throws `PlanLockedError` when it already has a
   * different plan; the same plan again changes nothing.
   */
  async declarePlan(plan: PlanRequest, run?: string): Promise<RunPlan | null> {
    const path = planPath(runId(run) ?? this.run);
    return await planOrNull(this.call<RunPlan>("PUT", path, planBody(plan)));
  }

  /** The run's plan with how much of each step is used, or `null`. */
  async getPlan(run?: string): Promise<RunPlan | null> {
    const path = planPath(runId(run) ?? this.run);
    return await planOrNull(this.call<RunPlan>("GET", path));
  }

  /**
   * Declares whom the run (`run`, or the client's) works for, before it
   * reads anything from outside. Throws `OnBehalfLockedError` when it
   * already has a different lock. `null` on an older server.
   */
  async declareOnBehalf(
    lock: OnBehalfRequest,
    run?: string
  ): Promise<RunOnBehalf | null> {
    const path = onBehalfPath(runId(run) ?? this.run);
    return await planOrNull(
      this.call<RunOnBehalf>("PUT", path, onBehalfBody(lock))
    );
  }

  /** Whom the run works for, or `null` when it declared nobody. */
  async getOnBehalf(run?: string): Promise<RunOnBehalf | null> {
    const path = onBehalfPath(runId(run) ?? this.run);
    return await planOrNull(this.call<RunOnBehalf>("GET", path));
  }

  /**
   * Links sub-agent run `run` below `parent`, so the runs are weighed as one
   * family. Throws `RunLinkedError` when `run` already has another parent;
   * the same parent again changes nothing. `null` on an older server.
   */
  async linkRun(run: string, parent: string): Promise<RunLink | null> {
    const body = linkBody(parent);
    return await planOrNull(this.call<RunLink>("PUT", linkPath(run), body));
  }

  /**
   * Reports an MCP server's tools exactly as `tools/list` gave them, and
   * answers which ones a person approved. New and changed definitions go
   * into one review request in the inbox.
   */
  reportTools(
    server: string,
    tools: unknown[],
    run?: string
  ): Promise<ToolPins> {
    const body = { agent: this.agent, run: runId(run) ?? this.run, server };
    return this.call<ToolPins>("POST", "/v1/tool-pins", { ...body, tools });
  }

  /** Reads a request, waiting up to `waitSeconds` for a decision. */
  check(id: string, waitSeconds = 0): Promise<Decision> {
    const query = waitSeconds > 0 ? `?wait_seconds=${waitSeconds}` : "";
    return this.call("GET", `/v1/requests/${encodeURIComponent(id)}${query}`);
  }

  /**
   * Takes back a request nobody has decided yet, or an approval still in
   * its cancel window.
   */
  withdraw(id: string): Promise<Decision> {
    return this.call("POST", `/v1/requests/${encodeURIComponent(id)}/withdraw`);
  }

  /** Says how an approved action went. Once per request. */
  reportOutcome(
    id: string,
    outcome: Outcome,
    note?: string
  ): Promise<Decision> {
    const path = `/v1/requests/${encodeURIComponent(id)}/outcome`;
    return this.call("POST", path, { note, outcome });
  }

  /**
   * Waits until the request is decided, or the time is up. A request still
   * pending at the end is withdrawn, so nobody approves it after the agent
   * has stopped listening. An approval in a cancel window is waited out
   * too, until `allowed` turns true or it is cancelled; one still in its
   * window when `timeoutMs` is up is withdrawn the same way, so it does not
   * go ahead after the agent has stopped waiting for it.
   */
  waitForDecision(
    decision: Decision,
    options: WaitOptions = {}
  ): Promise<Decision> {
    const deadline =
      options.timeoutMs === undefined
        ? Number.POSITIVE_INFINITY
        : this.now() + options.timeoutMs;
    return this.follow(decision, deadline);
  }

  /** Checks again until the request is settled or its wait is over. */
  private async follow(latest: Decision, deadline: number): Promise<Decision> {
    const pending = latest.status === "pending";
    if (!(pending || inCancelWindow(latest))) {
      return latest;
    }
    const until = pending ? Date.parse(latest.expires_at) : windowEnds(latest);
    const left = Math.ceil(
      (Math.min(until, deadline) - this.now()) / MS_PER_SECOND
    );
    if (left <= 0) {
      return this.giveUp(latest);
    }
    const next = await this.check(latest.id, Math.min(left, MAX_WAIT_SECONDS));
    return this.follow(next, deadline);
  }

  /**
   * Asks, waits for the answer, and runs `act` only on an approval, passing
   * it the decision. Reports the outcome afterwards: `succeeded` with what
   * `act` returned when it is a string, or `failed` with the error. Throws
   * `NotApprovedError` when the answer is anything but yes, and
   * `RunStoppedError` without running `act` when a person stopped the run.
   *
   * When the person approved a changed version, `act` runs only with
   * `acceptChanges`; otherwise nothing is done, the outcome is reported as
   * failed, and `ChangedApprovalError` (a `NotApprovedError`) is thrown.
   *
   * When `act` fails, its error is thrown even if reporting the failure did
   * not work. When `act` succeeds but the success cannot be reported, the
   * reporting error is thrown: the action did happen.
   */
  guard<T>(
    request: ApprovalRequest,
    act: (decision: Decision) => Promise<T>,
    options: GuardOptions = {}
  ): Promise<T> {
    return guardAction(this, request, act, options);
  }

  /**
   * Takes back a request the agent stops waiting for: one still pending, or
   * an approval still in its cancel window. When it was settled meanwhile,
   * it is read again and returned as it now stands.
   */
  async giveUp(decision: Decision): Promise<Decision> {
    try {
      return keptWindow(await this.withdraw(decision.id), decision);
    } catch (error) {
      if (error instanceof ApprovalApiError && error.status === 409) {
        return this.check(decision.id);
      }
      throw error;
    }
  }

  private async call<T = Decision>(
    method: "GET" | "POST" | "PUT",
    path: string,
    body?: unknown
  ): Promise<T> {
    let response: Response;
    try {
      response = await this.send(`${this.apiUrl}${path}`, {
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: {
          authorization: `Bearer ${this.key}`,
          "content-type": "application/json",
        },
        method,
      });
    } catch (error) {
      throw unreachable(error);
    }
    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw refusal(json, response.status);
    }
    return json as T;
  }
}

/** A short, safe description of anything thrown. */
export function messageOf(error: unknown): string {
  return errorMessage(error);
}
