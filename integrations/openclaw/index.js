/**
 * VariantGate approvals for OpenClaw.
 *
 * A `before_tool_call` hook sends each gated tool call (by default `exec`,
 * `process` and `code_execution`, plus any file change to OpenClaw's own
 * settings) to a person in VariantGate and lets it run only after an
 * explicit yes. A missing key, an error, a no or no answer
 * blocks the call.
 */

import { Client } from "./client.js";
import { DEFAULT_TOOLS, Gate, gated, waitSeconds } from "./gate.js";
import { touchesOpenClaw } from "./self-edit.js";

const DEFAULT_AGENT = "OpenClaw";
const DEFAULT_API_URL = "https://api.variantgate.com";
/** Time on top of the wait for the API calls themselves. */
const HOOK_MARGIN_MS = 15_000;
const LONGEST_HOOK_MS = 600_000;
/** Below every other hook, so this one decides on the final arguments. */
const LAST = -1_000_000;

export function noKey(toolName) {
  return `Blocked: the VariantGate plugin has no agent key, so ${toolName} calls are not run. Make a key on the Agents page at https://variantgate.com/login and set it with \`openclaw config set plugins.entries.variantgate.config.agentKey <key>\` (or set VARIANTGATE_KEY for the Gateway).`;
}

export function failed(error) {
  const said = error instanceof Error ? error.message : String(error);
  return `Blocked: VariantGate could not be asked (${said}). Nothing was run.`;
}

function text(value, fallback) {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

/** The plugin's settings, with the defaults filled in. */
export function settingsOf(config = {}, env = process.env) {
  return {
    agent: text(config.agentName, DEFAULT_AGENT).slice(0, 200),
    apiUrl: text(config.apiUrl, DEFAULT_API_URL),
    key: text(config.agentKey, text(env.VARIANTGATE_KEY, "")),
    tools: Array.isArray(config.tools) ? config.tools : DEFAULT_TOOLS,
    wait: waitSeconds(config.waitSeconds),
  };
}

/** The `before_tool_call` handler. It never throws: any failure blocks. */
export function hookFor(settings, gate) {
  return async (event, ctx = {}) => {
    const toolName = String(event?.toolName ?? "");
    const params =
      event?.params && typeof event.params === "object" ? event.params : {};
    const asked =
      gated(toolName, settings.tools) || touchesOpenClaw(toolName, params);
    if (!asked) {
      return;
    }
    if (!settings.key) {
      return { block: true, blockReason: noKey(toolName) };
    }
    try {
      const session = String(ctx.sessionKey ?? ctx.sessionId ?? "");
      const message = await gate.decide(
        toolName,
        params,
        session,
        settings.wait
      );
      // Approved: run exactly what the person saw. The hook runs last, and
      // OpenClaw keeps the last returned params, so another plugin's rewrite
      // of the arguments cannot slip in after the approval.
      return message === null
        ? { params }
        : { block: true, blockReason: message };
    } catch (error) {
      return { block: true, blockReason: failed(error) };
    }
  };
}

export default {
  description:
    "Ask a person in VariantGate before OpenClaw runs a shell command or code.",
  id: "variantgate",
  name: "VariantGate approvals",
  register(api) {
    const settings = settingsOf(api.pluginConfig ?? {});
    const gate = new Gate(
      () =>
        new Client({
          agent: settings.agent,
          apiUrl: settings.apiUrl,
          key: settings.key,
        })
    );
    const timeoutMs = Math.min(
      settings.wait * 1000 + HOOK_MARGIN_MS,
      LONGEST_HOOK_MS
    );
    api.on("before_tool_call", hookFor(settings, gate), {
      priority: LAST,
      timeoutMs,
    });
  },
};
