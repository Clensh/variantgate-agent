/**
 * A `PreToolUse` hook for Claude Code and Codex, a `BeforeTool` hook for
 * Gemini CLI, and `beforeShellExecution` / `beforeMCPExecution` hooks for
 * Cursor, a `preToolUse` hook for GitHub Copilot CLI, a `PreToolUse`
 * hook file for Cline, a `PreToolUse` hook from the goose plugin, the plugin
 * `setup opencode` writes for OpenCode (and
 * `setup kilo` for Kilo) and `PreToolUse` hooks for Qwen Code, Crush and Factory
 * Droid:
 * before the agent
 * runs a tool, ask a person through the approvals API, and allow or deny the
 * call.
 * For Claude Code it also answers `PermissionRequest`, which runs only when
 * Claude Code is about to ask on its own, so calls its permission rules
 * allow never reach the inbox.
 *
 * A request nobody answers in time is withdrawn and the call is denied. If
 * the API cannot be reached, Claude Code gets the call back for its own
 * permission prompt, unless it runs with --dangerously-skip-permissions,
 * which has no prompt and would run the call; there it is denied. Codex, Gemini CLI, Cursor, Copilot CLI and Cline cannot do
 * that (an "ask" lets the call go ahead in Codex and in Cursor's CLI with
 * `--force`, hangs a headless Gemini CLI, and is a no in Copilot's `-p`
 * runs), so for them the call is denied, as it is when Cursor or Copilot
 * CLI runs the Claude Code hook from Claude Code's settings. A call
 * the agent key may not ask about is always denied. On `PermissionRequest`
 * the hook then prints nothing, which leaves Claude Code's own prompt in
 * place.
 *
 * `VARIANTGATE_HOOK_WAIT` (`VARIANTGATE_GEMINI_HOOK_WAIT` for Gemini CLI,
 * `VARIANTGATE_CURSOR_HOOK_WAIT` for Cursor, `VARIANTGATE_COPILOT_HOOK_WAIT`
 * for Copilot CLI, `VARIANTGATE_CLINE_HOOK_WAIT` for Cline,
 * `VARIANTGATE_OPENCODE_HOOK_WAIT` for OpenCode, `VARIANTGATE_KILO_HOOK_WAIT`
 * for Kilo, `VARIANTGATE_DROID_HOOK_WAIT` for Droid, `VARIANTGATE_QWEN_HOOK_WAIT`
 * for Qwen Code) is the whole wait, in seconds. A few seconds after it the
 * hook answers whatever the network is doing, because a hook that outlives
 * its client's timeout lets the call through in Gemini CLI, Copilot CLI,
 * Cline and Qwen Code.
 * Reading the call has its own
 * short limit for the same reason.
 */

import { withdrawnFromWindow } from "./cancel-window.js";
import type { Io } from "./cli.js";
import { type ApprovalClient, MAX_WAIT_SECONDS } from "./client.js";
import { PERMISSION_REQUEST, printable, waitSeconds } from "./hook-answer.js";
import { answeredBeforeAsking } from "./hook-early.js";
import {
  type HookClient,
  requestFor,
  runOf,
  type ToolCall,
} from "./hook-request.js";
import { failure, type Verdict, verdict } from "./hook-verdict.js";
import { runId } from "./run.js";

const MS_PER_SECOND = 1000;
/** How long after the wait the hook stops waiting for the network. */
const GRACE_SECONDS = 5;
/** How long the hook then tries to take back a request still open. */
const WITHDRAW_SECONDS = 3;
/** How long the client has to hand the hook its tool call on stdin. */
const STDIN_SECONDS = 5;

/**
 * Reads the tool call, asks, and prints the client's answer, exiting 0. With
 * no key it throws, so the command exits 2, which Cursor and Claude Code read
 * as a deny. For Cline, which reads that as a yes, `cli.ts` prints a cancel.
 */
export async function toolHook(
  io: Io,
  connect: (host: Host | undefined) => Promise<ApprovalClient>,
  kind: HookClient,
  apiUrl: string
): Promise<number> {
  const text = await within(io.stdin(), STDIN_SECONDS);
  // Copilot CLI runs the Claude Code hooks in a project's
  // .claude/settings.json too, with COPILOT_HOOK_DEPTH set (its shell
  // commands get only COPILOT_CLI). There the hook keeps to Copilot's
  // 30-second timeout and never asks.
  const underCopilot =
    kind === "claude-code" && io.env.COPILOT_HOOK_DEPTH !== undefined;
  if (text === undefined) {
    // Cursor sets CURSOR_VERSION for every hook it runs, Claude Code's too.
    const askable =
      kind === "claude-code" && !io.env.CURSOR_VERSION && !underCopilot;
    const [permission, reason] = failure(new Error("no tool call"), askable);
    io.stdout(JSON.stringify(printable(kind, false, permission, reason)));
    return 0;
  }
  const call = parseCall(text);
  const early = answeredBeforeAsking(call, kind, apiUrl, io);
  if (early !== undefined) {
    if (early) {
      io.stdout(JSON.stringify(printable(kind, false, ...early)));
    }
    return 0;
  }
  // Cursor also runs Claude Code's hooks, and its hook runner adds
  // cursor_version to every call. There the hook keeps to Cursor's
  // 60-second timeout, never asks (Cursor's CLI would ignore it), and the
  // request names Cursor as the agent.
  const underCursor = kind === "cursor" || call.cursor_version !== undefined;
  const host = hostOf(underCursor, underCopilot);
  const client = await connect(host);
  const wait = waitSeconds(io.env, host ?? kind);
  // Under --dangerously-skip-permissions Claude Code has no prompt to hand
  // the call back to: there an "ask" lets it run without anyone seeing it.
  const bypassed = call.permission_mode === "bypassPermissions";
  const askable = kind === "claude-code" && host === undefined && !bypassed;
  const onRequest =
    kind === "claude-code" && call.hook_event_name === PERMISSION_REQUEST;
  const run = runId(io.env.VARIANTGATE_RUN) ?? runOf(call, host ?? kind);
  const how = { askable, kind, onRequest, run, wait };
  const [permission, reason] = await withDeadline(
    client,
    (opened) => decide(client, call, how, opened),
    wait,
    askable
  );
  // Copilot reads a hook's allow as leave to skip its own permissions,
  // --deny-tool rules too, so there an approved call gets no answer.
  const quiet = host === "copilot" && permission === "allow";
  const printed = quiet ? null : printable(kind, onRequest, permission, reason);
  if (printed) {
    io.stdout(JSON.stringify(printed));
  }
  return 0;
}

/** Another client running Claude Code's hooks, which the requests name. */
export type Host = "cursor" | "copilot";

function hostOf(underCursor: boolean, underCopilot: boolean): Host | undefined {
  if (underCursor) {
    return "cursor";
  }
  return underCopilot ? "copilot" : undefined;
}

/** The request this run of the hook is opening: the id once the API says it. */
interface Asked {
  id?: Promise<string | undefined>;
}

/** How this run of the hook asks and answers. */
interface How {
  /** Whether the client reads an "ask" as its own prompt, not as a yes. */
  askable: boolean;
  kind: HookClient;
  onRequest: boolean;
  /** The run the call belongs to, if any. */
  run: string | undefined;
  wait: number;
}

/** Asks about the call and waits for the answer, `wait` seconds at most. */
async function decide(
  client: ApprovalClient,
  call: ToolCall,
  { askable, kind, onRequest, run, wait }: How,
  opened: Asked
): Promise<Verdict> {
  const giveUp = Date.now() + wait * MS_PER_SECOND;
  try {
    // Opened without waiting, so the id is known at once and the request
    // can be taken back if the answer does not come in time.
    const asking = client.ask({
      ...requestFor(call, kind),
      run,
      ttlSeconds: wait + MAX_WAIT_SECONDS,
    });
    opened.id = asking.then(
      (opening) => opening.id,
      () => undefined
    );
    const asked = await asking;
    const decision = await client.waitForDecision(asked, {
      timeoutMs: Math.max(0, giveUp - Date.now()),
    });
    const [permission, reason] = verdict(decision);
    // Nobody answered in time: on a permission request, Claude Code's own
    // prompt is still there for the person at the terminal.
    // A request taken back from its cancel window was approved, with a
    // wait: the terminal's own prompt must not skip that wait.
    const unanswered =
      UNANSWERED.has(decision.status) && !withdrawnFromWindow(decision);
    return onRequest && unanswered ? ["ask", reason] : [permission, reason];
  } catch (error) {
    return failure(error, askable);
  }
}

/**
 * The verdict, or a failure if the network has not answered in time. A
 * request still open then, or still being opened, is taken back if the API
 * answers within a few seconds, so nobody approves a call the agent was told
 * not to make.
 */
async function withDeadline(
  client: ApprovalClient,
  work: (opened: Asked) => Promise<Verdict>,
  wait: number,
  askable: boolean
): Promise<Verdict> {
  const opened: Asked = {};
  const limit = wait + GRACE_SECONDS;
  const settled = await within(work(opened), limit);
  if (settled) {
    return settled;
  }
  const id = opened.id && (await within(opened.id, WITHDRAW_SECONDS));
  if (id) {
    await within(
      client.withdraw(id).catch(() => null),
      WITHDRAW_SECONDS
    );
  }
  return failure(new Error(`no answer in ${limit} s`), askable);
}

/** What `work` gives within `seconds`, or `undefined` once they are up. */
async function within<T>(
  work: Promise<T>,
  seconds: number
): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), seconds * MS_PER_SECOND);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** How a request ends when nobody decided it. */
const UNANSWERED = new Set(["expired", "withdrawn"]);

function parseCall(text: string): ToolCall {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as ToolCall)
      : {};
  } catch {
    return {};
  }
}
