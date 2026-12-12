/** What each client reads back from its hook, and how long each hook waits. */

import { AMP_HOOK_WAIT_SECONDS } from "./hook-amp.js";
import {
  CLINE_HOOK_WAIT_SECONDS,
  CLINE_MAX_WAIT_SECONDS,
  clineAnswer,
} from "./hook-cline.js";
import { COPILOT_HOOK_WAIT_SECONDS, copilotAnswer } from "./hook-copilot.js";
import {
  CRUSH_HOOK_WAIT_SECONDS,
  CRUSH_MAX_WAIT_SECONDS,
  crushAnswer,
} from "./hook-crush.js";
import { CURSOR_HOOK_WAIT_SECONDS, cursorAnswer } from "./hook-cursor.js";
import {
  DROID_HOOK_WAIT_SECONDS,
  DROID_MAX_WAIT_SECONDS,
  droidAnswer,
} from "./hook-droid.js";
import { GEMINI_HOOK_WAIT_SECONDS, geminiAnswer } from "./hook-gemini.js";
import {
  GOOSE_HOOK_WAIT_SECONDS,
  GOOSE_MAX_WAIT_SECONDS,
  gooseAnswer,
} from "./hook-goose.js";
import {
  OPENCODE_HOOK_WAIT_SECONDS,
  OPENCODE_MAX_WAIT_SECONDS,
  opencodeAnswer,
} from "./hook-opencode.js";
import { PI_HOOK_WAIT_SECONDS } from "./hook-pi.js";
import { QWEN_HOOK_WAIT_SECONDS, QWEN_MAX_WAIT_SECONDS } from "./hook-qwen.js";
import type { HookClient } from "./hook-request.js";

/**
 * How long the Claude Code and Codex hooks wait for a person by default. Both
 * give a hook ten minutes; two leave time for a phone notification to be
 * seen. Gemini CLI and Cursor give a hook only 60 seconds, Copilot CLI 30
 * and Cline 120: see `hook-gemini.ts`, `hook-cursor.ts`, `hook-copilot.ts`
 * and `hook-cline.ts`, Qwen Code 60: see `hook-qwen.ts`. OpenCode and Kilo wait for their plugin as long as it
 * takes: see `hook-opencode.ts`.
 */
export const DEFAULT_HOOK_WAIT_SECONDS = 120;

export type Permission = "allow" | "deny" | "ask";

/** Clients whose plugin or extension starts the hook and reads its answer. */
const PLUGINS: ReadonlySet<HookClient> = new Set([
  "opencode",
  "kilo",
  "amp",
  "pi",
]);

export const PERMISSION_REQUEST = "PermissionRequest";

/** What to print for this client and event, or `null` for nothing. */
export function printable(
  kind: HookClient,
  onRequest: boolean,
  permission: Permission,
  reason: string
) {
  if (onRequest) {
    return permissionAnswer(permission, reason);
  }
  // None of these reads an "ask" safely, so anything but an allow is a deny.
  const plain = permission === "allow" ? "allow" : "deny";
  if (kind === "gemini") {
    return geminiAnswer(plain, reason);
  }
  if (kind === "cursor") {
    return cursorAnswer(plain, reason);
  }
  if (kind === "copilot") {
    return copilotAnswer(plain, reason);
  }
  if (kind === "cline") {
    return clineAnswer(plain, reason);
  }
  if (kind === "codex") {
    return codexAnswer(plain, reason);
  }
  if (kind === "droid") {
    return droidAnswer(plain, reason);
  }
  if (kind === "goose") {
    return gooseAnswer(plain, reason);
  }
  if (kind === "crush") {
    return crushAnswer(plain, reason);
  }
  // Amp's plugin and Pi's extension read the same answer OpenCode's does.
  if (PLUGINS.has(kind)) {
    return opencodeAnswer(plain, reason);
  }
  // Qwen Code reads Claude Code's answer, but its "ask" is a no in `-p`.
  return answer(kind === "qwen-code" ? plain : permission, reason);
}

/**
 * The JSON Claude Code reads from a `PermissionRequest` hook, or `null` to
 * leave the decision to Claude Code's own prompt. That event has no "ask".
 */
export function permissionAnswer(permission: Permission, reason: string) {
  if (permission === "ask") {
    return null;
  }
  const decision =
    permission === "allow"
      ? { behavior: permission }
      : { behavior: permission, message: reason };
  return {
    hookSpecificOutput: { decision, hookEventName: PERMISSION_REQUEST },
  };
}

/** The JSON Claude Code and Codex read from a `PreToolUse` hook. */
export function answer(permission: Permission, reason: string) {
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: permission,
      permissionDecisionReason: reason,
    },
  };
}

/**
 * The JSON Codex reads from a `PreToolUse` hook. A deny blocks the call with
 * the reason. Codex takes `permissionDecision: "allow"` only with an
 * `updatedInput` and otherwise marks the hook as failed (and runs the call),
 * so an approval carries no decision, only who approved, for the model.
 */
export function codexAnswer(permission: "allow" | "deny", reason: string) {
  if (permission === "deny") {
    return answer(permission, reason);
  }
  return {
    hookSpecificOutput: {
      additionalContext: reason,
      hookEventName: "PreToolUse",
    },
  };
}

/** The variable each client's hook reads its wait from, and the default. */
const WAITS: Record<HookClient, [string, number]> = {
  amp: ["VARIANTGATE_AMP_HOOK_WAIT", AMP_HOOK_WAIT_SECONDS],
  "claude-code": ["VARIANTGATE_HOOK_WAIT", DEFAULT_HOOK_WAIT_SECONDS],
  cline: ["VARIANTGATE_CLINE_HOOK_WAIT", CLINE_HOOK_WAIT_SECONDS],
  codex: ["VARIANTGATE_HOOK_WAIT", DEFAULT_HOOK_WAIT_SECONDS],
  copilot: ["VARIANTGATE_COPILOT_HOOK_WAIT", COPILOT_HOOK_WAIT_SECONDS],
  crush: ["VARIANTGATE_CRUSH_HOOK_WAIT", CRUSH_HOOK_WAIT_SECONDS],
  cursor: ["VARIANTGATE_CURSOR_HOOK_WAIT", CURSOR_HOOK_WAIT_SECONDS],
  droid: ["VARIANTGATE_DROID_HOOK_WAIT", DROID_HOOK_WAIT_SECONDS],
  gemini: ["VARIANTGATE_GEMINI_HOOK_WAIT", GEMINI_HOOK_WAIT_SECONDS],
  goose: ["VARIANTGATE_GOOSE_HOOK_WAIT", GOOSE_HOOK_WAIT_SECONDS],
  kilo: ["VARIANTGATE_KILO_HOOK_WAIT", OPENCODE_HOOK_WAIT_SECONDS],
  opencode: ["VARIANTGATE_OPENCODE_HOOK_WAIT", OPENCODE_HOOK_WAIT_SECONDS],
  pi: ["VARIANTGATE_PI_HOOK_WAIT", PI_HOOK_WAIT_SECONDS],
  "qwen-code": ["VARIANTGATE_QWEN_HOOK_WAIT", QWEN_HOOK_WAIT_SECONDS],
};

/**
 * The wait in seconds. Gemini CLI, Cursor, Copilot CLI, Cline and OpenCode read their own variables, so a
 * longer wait exported for Claude Code never outlives their hook timeout.
 */
export function waitSeconds(
  env: Record<string, string | undefined>,
  kind: HookClient
): number {
  const [name, fallback] = WAITS[kind];
  const value = Number(env[name]);
  const wait = Number.isInteger(value) && value > 0 ? value : fallback;
  // Cline's 120 seconds cannot be changed, and a hook past them is ignored;
  // Qwen Code runs the call after 60 seconds, whatever the hook's timeout.
  if (kind === "cline") {
    return Math.min(wait, CLINE_MAX_WAIT_SECONDS);
  }
  if (kind === "qwen-code") {
    return Math.min(wait, QWEN_MAX_WAIT_SECONDS);
  }
  // Droid runs the call when the hook outlives its timeout.
  if (kind === "droid") {
    return Math.min(wait, DROID_MAX_WAIT_SECONDS);
  }
  // Crush runs the call when the hook outlives its timeout.
  if (kind === "crush") {
    return Math.min(wait, CRUSH_MAX_WAIT_SECONDS);
  }
  // goose blocks a hook that outlives the plugin's timeout: answer first.
  if (kind === "goose") {
    return Math.min(wait, GOOSE_MAX_WAIT_SECONDS);
  }
  return PLUGINS.has(kind) ? Math.min(wait, OPENCODE_MAX_WAIT_SECONDS) : wait;
}
